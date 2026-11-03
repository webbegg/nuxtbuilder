import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { runScript, type ScriptChild, type ScriptSpawn } from './scripts.mts'

interface Call {
  line: string
  env: NodeJS.ProcessEnv | undefined
  shell: boolean | string | undefined
  child: FakeChild
}

interface FakeChild extends ScriptChild {
  stdout: PassThrough
  stderr: PassThrough
  killed: NodeJS.Signals[]
  emit(event: string, ...args: unknown[]): boolean
  exit(code: number | null, signal?: NodeJS.Signals | null): void
}

// A spawn that records each command line. A child exits on its own with the code `exits` gives
// its command line (0 by default); `'running'` keeps it running until the test ends it.
function fakeSpawn(exits: Record<string, number | 'running'> = {}): {
  spawn: ScriptSpawn
  calls: Call[]
  lines: () => string[]
} {
  const calls: Call[] = []
  const spawn: ScriptSpawn = (command, args, options) => {
    const line = [command, ...args].join(' ')
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      killed: [] as NodeJS.Signals[],
      exit(code: number | null, signal: NodeJS.Signals | null = null) {
        setImmediate(() => child.emit('close', code, signal))
      },
      kill(signal: NodeJS.Signals = 'SIGTERM') {
        child.killed.push(signal)
        child.exit(null, signal)
        return true
      }
    }) as FakeChild
    calls.push({ line, env: options.env, shell: options.shell, child })
    const exit = exits[line] ?? 0
    if (exit !== 'running') child.exit(exit)
    return child
  }
  return { spawn, calls, lines: () => calls.map((call) => call.line) }
}

const quiet = { out: { write: () => true }, log: { error: () => {} } }

async function run(
  argv: string[],
  exits: Record<string, number | 'running'> = {},
  platform: NodeJS.Platform = 'linux'
): Promise<{ status: number; lines: string[]; calls: Call[] }> {
  const fake = fakeSpawn(exits)
  const status = await runScript(argv, { spawn: fake.spawn, platform, env: { A: 'b' }, ...quiet })
  return { status, lines: fake.lines(), calls: fake.calls }
}

describe('runScript', () => {
  it('runs a single-tool script with the extra arguments and returns its exit code', async () => {
    expect(await run(['dev:nuxt', '--port', '3001'])).toMatchObject({
      status: 0,
      lines: ['nuxt dev --port 3001']
    })
    expect((await run(['dev:nuxt'], { 'nuxt dev': 4 })).status).toBe(4)
  })

  it('packages after building Nuxt with the electron preset and building main and preload', async () => {
    const { status, lines, calls } = await run(['build:unpack', '--publish', 'never'])
    expect(status).toBe(0)
    expect(lines).toEqual([
      'nuxt build',
      'electron-vite build',
      'electron-builder --dir --publish never'
    ])
    expect(calls[0].env).toEqual({ A: 'b', NUXT_DESKTOP: '1' })
    expect(calls[1].env).toEqual({ A: 'b' })
  })

  it.each([
    ['build:win', '--win'],
    ['build:mac', '--mac'],
    ['build:linux', '--linux']
  ])('%s packages for its platform with electron-builder %s', async (name, flag) => {
    expect((await run([name])).lines).toEqual([
      'nuxt build',
      'electron-vite build',
      `electron-builder ${flag}`
    ])
  })

  it('stops at the first failing step and returns its exit code', async () => {
    const { status, lines } = await run(['build:mac'], { 'electron-vite build': 2 })
    expect(status).toBe(2)
    expect(lines).toEqual(['nuxt build', 'electron-vite build'])
  })

  it.each([
    ['dev:electron', ['electron-vite dev']],
    ['start', ['electron-vite preview']],
    ['build', ['nuxt build']],
    ['build:nuxt', ['nuxt build']],
    ['build:electron', ['electron-vite build']],
    ['preview', ['nuxt preview']],
    ['postinstall', ['nuxt prepare', 'electron-builder install-app-deps']],
    ['lint', ['eslint .']],
    ['typecheck', ['nuxt typecheck']]
  ])('%s runs %j', async (name, expected) => {
    expect(await run([name])).toMatchObject({ status: 0, lines: expected })
  })

  it('builds Nuxt with the electron preset only for build:nuxt, overriding an inherited value', async () => {
    const fake = fakeSpawn()
    await runScript(['build:nuxt'], { spawn: fake.spawn, env: { NUXT_DESKTOP: '0' }, ...quiet })
    expect(fake.calls[0].env?.NUXT_DESKTOP).toBe('1')
    expect((await run(['build'])).calls[0].env).toEqual({ A: 'b' })
  })

  it('needs a shell on Windows, where the tools are .cmd shims, and nowhere else', async () => {
    expect((await run(['lint'], {}, 'win32')).calls[0].shell).toBe(true)
    expect((await run(['lint'], {}, 'darwin')).calls[0].shell).toBe(false)
  })

  it('fails with a hint when a tool cannot be started', async () => {
    const errors: string[] = []
    const spawn: ScriptSpawn = () => {
      const child = Object.assign(new EventEmitter(), { kill: () => true }) as ScriptChild &
        EventEmitter
      setImmediate(() => child.emit('error', new Error('spawn nuxt ENOENT')))
      return child
    }
    const status = await runScript(['build:nuxt'], {
      spawn,
      ...quiet,
      log: { error: (message) => errors.push(message) }
    })
    expect(status).toBe(1)
    expect(errors.join('\n')).toContain('package script')
  })

  it('fails when a step was killed by a signal', async () => {
    const fake = fakeSpawn({ 'nuxt build': 'running' })
    const done = runScript(['build:unpack'], { spawn: fake.spawn, ...quiet })
    await new Promise((resolve) => setImmediate(resolve))
    fake.calls[0].child.exit(null, 'SIGKILL')
    expect(await done).toBe(1)
    expect(fake.lines()).toEqual(['nuxt build'])
  })
})

describe('runScript dev', () => {
  const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await tick()
  }

  async function startDev(argv: string[] = ['dev']): Promise<{
    done: Promise<number>
    calls: Call[]
    output: string[]
  }> {
    const fake = fakeSpawn({ 'nuxt dev': 'running', 'electron-vite dev': 'running' })
    const output: string[] = []
    const done = runScript(argv, {
      spawn: fake.spawn,
      out: { write: (text: string) => output.push(text) },
      log: quiet.log
    })
    await settle()
    // The first call is the `nuxt prepare` that runs before both.
    return { done, calls: fake.calls.slice(1), output }
  }

  it('runs nuxt prepare to the end before starting dev:nuxt and dev:electron', async () => {
    const fake = fakeSpawn({
      'nuxt prepare': 'running',
      'nuxt dev': 'running',
      'electron-vite dev': 'running'
    })
    const done = runScript(['dev', '--logLevel', 'info'], { spawn: fake.spawn, ...quiet })
    await settle()
    expect(fake.lines()).toEqual(['nuxt prepare'])
    fake.calls[0].child.exit(0)
    await settle()
    expect(fake.lines()).toEqual([
      'nuxt prepare',
      'nuxt dev --logLevel info',
      'electron-vite dev --logLevel info'
    ])
    for (const call of fake.calls.slice(1)) call.child.exit(0)
    expect(await done).toBe(0)
  })

  it('starts neither dev process when nuxt prepare fails', async () => {
    expect(await run(['dev'], { 'nuxt prepare': 5 })).toMatchObject({
      status: 5,
      lines: ['nuxt prepare']
    })
  })

  it('starts dev:nuxt and dev:electron side by side, both with the extra arguments', async () => {
    const { calls, done } = await startDev(['dev', '--logLevel', 'info'])
    expect(calls.map((call) => call.line)).toEqual([
      'nuxt dev --logLevel info',
      'electron-vite dev --logLevel info'
    ])
    for (const call of calls) call.child.exit(0)
    expect(await done).toBe(0)
  })

  it('prefixes each line of output with the script it comes from', async () => {
    const { calls, done, output } = await startDev()
    calls[0].child.stdout.end('Local: http://localhost:3000\nready')
    calls[1].child.stderr.end('electron started\n')
    for (const call of calls) call.child.exit(0)
    await done
    expect(output).toEqual(
      expect.arrayContaining([
        'dev:nuxt: Local: http://localhost:3000\n',
        'dev:nuxt: ready\n',
        'dev:electron: electron started\n'
      ])
    )
  })

  it('keeps nuxt dev running when Electron exits cleanly', async () => {
    const { calls, done } = await startDev()
    calls[1].child.exit(0)
    await tick()
    await tick()
    expect(calls[0].child.killed).toEqual([])
    calls[0].child.exit(0)
    expect(await done).toBe(0)
  })

  it('stops the other process and fails when one exits with an error', async () => {
    const { calls, done } = await startDev()
    calls[0].child.exit(3)
    expect(await done).toBe(3)
    expect(calls[1].child.killed).toEqual(['SIGTERM'])
  })

  it('stops both processes when the CLI is told to stop', async () => {
    const signals = new EventEmitter()
    const fake = fakeSpawn({ 'nuxt dev': 'running', 'electron-vite dev': 'running' })
    const done = runScript(['dev'], { spawn: fake.spawn, signals, ...quiet })
    await settle()
    signals.emit('SIGTERM', 'SIGTERM')
    expect(await done).toBe(1)
    expect(fake.calls.map((call) => call.child.killed)).toEqual([[], ['SIGTERM'], ['SIGTERM']])
    expect(signals.listenerCount('SIGTERM')).toBe(0)
    expect(signals.listenerCount('SIGINT')).toBe(0)
  })
})

describe('runScript signals', () => {
  it('stops the running step on Ctrl-C and runs no further step', async () => {
    const signals = new EventEmitter()
    const fake = fakeSpawn({ 'nuxt build': 'running' })
    const done = runScript(['build:unpack'], { spawn: fake.spawn, signals, ...quiet })
    await new Promise((resolve) => setImmediate(resolve))
    signals.emit('SIGINT', 'SIGINT')
    expect(await done).toBe(1)
    expect(fake.lines()).toEqual(['nuxt build'])
    expect(fake.calls[0].child.killed).toEqual(['SIGINT'])
  })
})
