#!/usr/bin/env node
// Agent driver for a NuxtBuilder desktop app (Nuxt dev server + Electron): the app in
// the working directory, or the one APP_DIR names.
//
// One-shot commands, no REPL: `up` starts both processes in the background and
// leaves them running; every other command connects to the running Electron
// renderer over the Chrome DevTools Protocol (CDP), does one thing, and exits.
// Only Node built-ins are used (global fetch and WebSocket, Node >= 22).
//
// Usage: pnpm exec nuxtbuilder-run <command> [args]
// (from the app's directory; run `help` for the command list)
// A background (tray) app starts without a window: `up` then waits for the tray, and
// `open` launches the app a second time, which opens the running copy's main window.
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const APP_DIR = path.resolve(process.env.APP_DIR ?? process.cwd())
const APP_NAME = path.basename(APP_DIR)
const NUXT_URL = process.env.NUXT_DEV_URL ?? 'http://localhost:3000'
const CDP_PORT = Number(process.env.CDP_PORT ?? 9333)
const RUN_DIR = process.env.NUXTBUILDER_RUN_DIR ?? path.join(os.tmpdir(), `${APP_NAME}-run`)
const SHOT_DIR = process.env.SCREENSHOT_DIR ?? path.join(os.tmpdir(), `${APP_NAME}-shots`)
// Renderer commands drive the first window whose path starts with PAGE (e.g. an alert window).
const PAGE = process.env.PAGE
// Logged by the host once it registered the tray (background mode).
const TRAY_READY = '[tray] registered'
const STATE_FILE = path.join(RUN_DIR, 'state.json')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(label, check, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check().catch(() => false)) return
    await sleep(intervalMs)
  }
  throw new Error(`Timed out after ${timeoutMs / 1000}s waiting for ${label}`)
}

async function httpOk(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000) })
  return res.ok
}

// ---------------------------------------------------------------- process control

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return {}
  }
}

function isAlive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// Detached so the child leads its own process group: `down` kills the whole group
// (pnpm -> nuxt / electron-vite -> Electron) in one signal.
function startDetached(name, args) {
  const log = path.join(RUN_DIR, `${name}.log`)
  const fd = fs.openSync(log, 'w')
  const child = spawn('pnpm', args, { cwd: APP_DIR, detached: true, stdio: ['ignore', fd, fd] })
  child.unref()
  fs.closeSync(fd)
  console.log(`${name}: pid ${child.pid}, log ${log}`)
  return child.pid
}

function tail(file, lines = 15) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').slice(-lines).join('\n')
  } catch {
    return '(no log)'
  }
}

// Electron's postinstall can leave node_modules/electron without its binary
// (no path.txt): electron-vite then fails with "Error: Electron uninstall".
// Re-run the installer; if it still writes nothing, unpack the cached zip ourselves.
function ensureElectron() {
  const require = createRequire(path.join(APP_DIR, 'package.json'))
  const dir = path.dirname(require.resolve('electron/package.json'))
  const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const binaryPath = () => {
    try {
      return path.join(dir, 'dist', fs.readFileSync(path.join(dir, 'path.txt'), 'utf8'))
    } catch {
      return null
    }
  }
  const installed = () => {
    const bin = binaryPath()
    return bin !== null && fs.existsSync(bin)
  }
  if (installed()) {
    console.log(`electron ${version}: ok (${binaryPath()})`)
    return
  }
  console.log(`electron ${version}: binary missing, running its installer`)
  spawnSync(process.execPath, ['install.js'], { cwd: dir, stdio: 'inherit' })
  if (installed()) return console.log('electron: installed')

  if (process.platform !== 'darwin') {
    throw new Error(
      `Electron binary still missing in ${dir}; unpack it by hand (see the @nuxtbuilder/electron README)`
    )
  }
  const cacheRoot =
    process.env.electron_config_cache ?? path.join(os.homedir(), 'Library/Caches/electron')
  const zipName = `electron-v${version}-darwin-${process.arch}.zip`
  const zip = fs.existsSync(cacheRoot)
    ? fs
        .readdirSync(cacheRoot)
        .map((d) => path.join(cacheRoot, d, zipName))
        .find((p) => fs.existsSync(p))
    : undefined
  if (!zip) throw new Error(`Electron binary missing and ${zipName} not found under ${cacheRoot}`)
  console.log(`electron: unpacking ${zip}`)
  // ditto keeps the framework symlinks inside Electron.app intact.
  const res = spawnSync('ditto', ['-x', '-k', zip, path.join(dir, 'dist')], { stdio: 'inherit' })
  if (res.status !== 0) throw new Error('ditto failed to unpack the Electron zip')
  fs.writeFileSync(path.join(dir, 'path.txt'), 'Electron.app/Contents/MacOS/Electron')
  if (!installed()) throw new Error('Electron binary still missing after unpacking')
  console.log(`electron: unpacked (${binaryPath()})`)
}

async function up() {
  fs.mkdirSync(RUN_DIR, { recursive: true })
  const state = readState()
  if (groupAlive(state.nuxtPid) || groupAlive(state.electronPid)) {
    throw new Error('already running (run `down` first)')
  }
  if (await httpOk(NUXT_URL).catch(() => false)) {
    throw new Error(`${NUXT_URL} is already served by another process; stop it first`)
  }
  ensureElectron()

  // Nuxt first: Electron loads the dev URL as soon as it answers.
  const nuxtPid = startDetached('nuxt', ['dev:nuxt'])
  fs.writeFileSync(STATE_FILE, JSON.stringify({ nuxtPid }))
  try {
    await waitFor(`nuxt dev on ${NUXT_URL}`, () => httpOk(NUXT_URL), 180_000)
  } catch (error) {
    console.log(tail(path.join(RUN_DIR, 'nuxt.log')))
    throw error
  }
  console.log(`nuxt: ready on ${NUXT_URL}`)

  const electronPid = startDetached('electron', [
    'exec',
    'electron-vite',
    'dev',
    '--remoteDebuggingPort',
    String(CDP_PORT)
  ])
  fs.writeFileSync(STATE_FILE, JSON.stringify({ nuxtPid, electronPid }))
  const electronLog = path.join(RUN_DIR, 'electron.log')
  let started
  try {
    // A regular app mounts its window; a background app only registers its tray.
    await waitFor(
      'the Electron window to mount the Nuxt app (or the tray)',
      async () => {
        if (!isAlive(electronPid)) throw new Error('electron exited')
        if (await windowMounted()) return (started = 'window')
        if (tail(electronLog, 200).includes(TRAY_READY)) return (started = 'tray')
        return false
      },
      120_000
    )
  } catch (error) {
    console.log(tail(electronLog))
    throw error
  }
  if (started === 'tray') {
    // Give a regular window a moment, so "no window" is not just "not yet".
    await sleep(3000)
    const pages = await listPages().catch(() => [])
    console.log(
      `electron: running in the tray, ${pages.length} window(s), CDP on 127.0.0.1:${CDP_PORT}`
    )
  } else {
    console.log(`electron: window ready, CDP on 127.0.0.1:${CDP_PORT}`)
  }
}

// The Electron main process this driver started (found by its CDP port; helper processes
// carry --type=). For OS-level checks such as `lsappinfo` or System Events.
function electronMainPid() {
  const ps = spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' }).stdout ?? ''
  const line = ps
    .split('\n')
    .find((l) => l.includes(`--remote-debugging-port=${CDP_PORT}`) && !l.includes('--type='))
  return line ? Number(line.trim().split(/\s+/)[0]) : undefined
}

const windowMounted = () =>
  evaluate('!!document.querySelector("#__nuxt")?.__vue_app__').catch(() => false)

// Launches the app a second time, as a user would. A background app holds the
// single-instance lock, so this copy exits at once and the running one opens (or
// focuses) its main window. Needs the main build that `up` (electron-vite dev) wrote.
async function openWindow() {
  const state = readState()
  if (!groupAlive(state.electronPid)) throw new Error('not running (run `up` first)')
  const res = spawnSync('pnpm', ['exec', 'electron', '.'], {
    cwd: APP_DIR,
    encoding: 'utf8',
    timeout: 30_000
  })
  console.log(`second launch: exited with ${res.status ?? res.signal}`)
  await waitFor('the main window to mount the Nuxt app', windowMounted, 60_000)
  const pages = await listPages()
  console.log(`electron: window ready (${pages.length} window(s))`)
}

// True while any process of the group led by `pgid` is still running.
function groupAlive(pgid) {
  return pgid ? isAlive(-pgid) : false
}

async function down() {
  const state = readState()
  for (const [name, pid] of [
    ['electron', state.electronPid],
    ['nuxt', state.nuxtPid]
  ]) {
    if (!groupAlive(pid)) continue
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      // Group already gone.
    }
    // pnpm exits on SIGTERM but Electron ignores it, so wait on the whole group
    // and SIGKILL what is left; checking only the leader would orphan Electron.
    await waitFor(`${name} to exit`, async () => !groupAlive(pid), 10_000).catch(() => {
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        // Group already gone.
      }
    })
    console.log(`${name}: stopped`)
  }
  fs.rmSync(STATE_FILE, { force: true })
}

async function status() {
  const state = readState()
  console.log(
    `nuxt group ${state.nuxtPid ?? '-'}: ${groupAlive(state.nuxtPid) ? 'alive' : 'not running'}`
  )
  console.log(
    `electron group ${state.electronPid ?? '-'}: ${groupAlive(state.electronPid) ? 'alive' : 'not running'}`
  )
  console.log(`${NUXT_URL}: ${(await httpOk(NUXT_URL).catch(() => false)) ? 'serving' : 'down'}`)
  const page = await findPage().catch(() => null)
  console.log(`renderer: ${page ? `${page.title} @ ${page.url}` : 'no CDP page'}`)
  console.log(
    `tray: ${tail(path.join(RUN_DIR, 'electron.log'), 200).includes(TRAY_READY) ? 'registered' : 'none'}`
  )
  console.log(`electron main process: ${electronMainPid() ?? '-'}`)
}

// ---------------------------------------------------------------- CDP

// Renderer pages on the Nuxt origin: one per open window.
async function listPages() {
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, {
    signal: AbortSignal.timeout(3000)
  })
  const targets = await res.json()
  return targets.filter((t) => t.type === 'page' && t.url.startsWith(NUXT_URL))
}

async function findPage() {
  const pages = await listPages()
  const page = PAGE ? pages.find((p) => new URL(p.url).pathname.startsWith(PAGE)) : pages[0]
  if (!page) throw new Error(`no renderer page on ${NUXT_URL}${PAGE ?? ''} (is the app up?)`)
  return page
}

async function connect() {
  const page = await findPage()
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  const pending = new Map()
  const listeners = []
  let nextId = 0
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) reject(new Error(msg.error.message))
      else resolve(msg.result)
    } else if (msg.method) {
      for (const fn of listeners) fn(msg)
    }
  }
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = () => reject(new Error('CDP websocket failed to open'))
  })
  return {
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++nextId
        pending.set(id, { resolve, reject })
        ws.send(JSON.stringify({ id, method, params }))
      }),
    on: (fn) => listeners.push(fn),
    close: () => ws.close()
  }
}

async function evaluate(expression) {
  const cdp = await connect()
  try {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    })
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    }
    return result.value
  } finally {
    cdp.close()
  }
}

async function screenshot(name) {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  const file = path.join(SHOT_DIR, `${name || `ss-${Date.now()}`}.png`)
  const cdp = await connect()
  try {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(file, Buffer.from(data, 'base64'))
  } finally {
    cdp.close()
  }
  console.log(`screenshot: ${file}`)
}

// Reload the page and print everything it logs while loading.
async function consoleOnReload(ms) {
  const cdp = await connect()
  const lines = []
  let recording = false
  cdp.on((msg) => {
    if (!recording) return
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')
      lines.push(`console.${msg.params.type}: ${text}`)
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails
      lines.push(`EXCEPTION: ${d.exception?.description ?? d.text}`)
    } else if (msg.method === 'Log.entryAdded') {
      lines.push(
        `log.${msg.params.entry.level}: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`
      )
    }
  })
  try {
    await cdp.send('Runtime.enable')
    await cdp.send('Log.enable')
    // Runtime.enable replays messages from the current page; let those drain first.
    await sleep(500)
    recording = true
    await cdp.send('Page.reload', { ignoreCache: true })
    await sleep(ms)
  } finally {
    cdp.close()
  }
  console.log(lines.length ? lines.join('\n') : '(nothing logged)')
}

// How long `goto` waits for the Nuxt app to mount. The page can still be loading: right after a
// reload, `up`, or a full navigation `#__nuxt` is in the SSR HTML but `__vue_app__` is only set
// once the app mounts.
const MOUNT_WAIT_MS = 15_000

// Renderer expression: wait for the mounted app's router, then push `route` through it.
const gotoExpression = (route) => `(async () => {
  const router = () =>
    document.querySelector('#__nuxt')?.__vue_app__?.config?.globalProperties?.$router
  const deadline = Date.now() + ${MOUNT_WAIT_MS}
  while (!router()) {
    if (Date.now() > deadline) throw new Error('the Nuxt app did not mount within ${MOUNT_WAIT_MS / 1000}s')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await router().push(${JSON.stringify(route)})
})()`

// ---------------------------------------------------------------- commands

const COMMANDS = {
  up: {
    usage: 'up',
    help: 'fix Electron if needed, start nuxt dev + Electron (CDP on), wait until mounted',
    run: up
  },
  down: { usage: 'down', help: 'stop both processes (whole process groups)', run: down },
  status: { usage: 'status', help: 'pids, dev server and renderer page', run: status },
  windows: {
    usage: 'windows',
    help: 'list the open renderer windows (0 for a background app in the tray)',
    run: async () => {
      const pages = await listPages()
      console.log(`${pages.length} window(s)`)
      for (const page of pages) console.log(`  ${page.title} @ ${page.url}`)
    }
  },
  open: {
    usage: 'open',
    help: 'launch the app again: a background app opens its main window',
    run: openWindow
  },
  'ensure-electron': {
    usage: 'ensure-electron',
    help: 'repair a missing Electron binary only',
    run: ensureElectron
  },
  ss: {
    usage: 'ss [name]',
    help: 'screenshot of the renderer -> $SCREENSHOT_DIR/<name>.png',
    run: ([name]) => screenshot(name)
  },
  url: {
    usage: 'url',
    help: 'current renderer URL',
    run: async () => console.log(await evaluate('location.href'))
  },
  goto: {
    usage: 'goto <path>',
    help: 'client-side navigation through the Nuxt router (e.g. /, /hello); waits for the app to mount',
    run: async ([route]) => {
      if (!route) throw new Error('usage: goto <path>')
      await evaluate(gotoExpression(route))
      await sleep(500)
      console.log(await evaluate('location.href'))
    }
  },
  text: {
    usage: 'text [css-selector]',
    help: 'innerText of the selector (default: body)',
    run: async ([sel]) => {
      const expr = sel
        ? `document.querySelector(${JSON.stringify(sel)})?.innerText ?? '(not found)'`
        : 'document.body.innerText'
      console.log(await evaluate(expr))
    }
  },
  click: {
    usage: 'click <css-selector>',
    help: 'DOM click on the first match',
    run: async ([sel]) => {
      const r = await evaluate(
        `(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'NOT_FOUND'; el.click(); return 'OK' })()`
      )
      console.log(`click ${sel} -> ${r}`)
    }
  },
  'click-text': {
    usage: 'click-text <text>',
    help: 'DOM click on the link/button/role element whose text matches (exact first, then contains)',
    run: async (args) => {
      const text = args.join(' ')
      const r = await evaluate(`(() => {
        const t = ${JSON.stringify(text)}
        const els = [...document.querySelectorAll('a, button, label, [role]')]
        const el = els.find((e) => e.textContent.trim() === t) ?? els.find((e) => e.textContent.includes(t))
        if (!el) return 'NOT_FOUND'
        el.click()
        return 'OK: <' + el.tagName.toLowerCase() + '>'
      })()`)
      await sleep(300)
      console.log(`click-text ${JSON.stringify(text)} -> ${r}`)
    }
  },
  eval: {
    usage: 'eval <js>',
    help: 'evaluate in the renderer (promises awaited), print JSON',
    run: async (args) => console.log(JSON.stringify(await evaluate(args.join(' ')), null, 2))
  },
  invoke: {
    usage: 'invoke <channel> [json-arg...]',
    help: 'call a plugin IPC channel through window.desktop.invoke (preload allowlist applies)',
    run: async ([channel, ...rawArgs]) => {
      if (!channel) throw new Error('usage: invoke <channel> [json-arg...]')
      const args = rawArgs.map((a) => JSON.stringify(JSON.parse(a))).join(', ')
      const call = `window.desktop.invoke(${JSON.stringify(channel)}${args ? `, ${args}` : ''})`
      console.log(JSON.stringify(await evaluate(call), null, 2))
    }
  },
  console: {
    usage: 'console [ms]',
    help: 'reload the page and print console output/exceptions for ms (default 5000)',
    run: ([ms]) => consoleOnReload(Number(ms ?? 5000))
  },
  logs: {
    usage: 'logs [nuxt|electron] [lines]',
    help: 'tail a process log',
    run: ([name = 'electron', lines = '40']) =>
      console.log(tail(path.join(RUN_DIR, `${name}.log`), Number(lines)))
  }
}

function help() {
  console.log('usage: nuxtbuilder-run <command>\n')
  for (const { usage, help: text } of Object.values(COMMANDS))
    console.log(`  ${usage.padEnd(32)} ${text}`)
}

const [cmd, ...args] = process.argv.slice(2)
if (!cmd || cmd === 'help' || !COMMANDS[cmd]) {
  help()
  process.exit(cmd && cmd !== 'help' ? 1 : 0)
}
try {
  await COMMANDS[cmd].run(args)
} catch (error) {
  console.error(`ERROR: ${error.message}`)
  process.exit(1)
}
