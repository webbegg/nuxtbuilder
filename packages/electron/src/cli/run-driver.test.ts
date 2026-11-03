import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The `nuxtbuilder-run` bin, run as a process the way an app's run skill runs it. Only the
// commands that need no running app are exercised here; driving a real app is a manual check
// (see the apps' run skills).
const BIN = path.resolve(import.meta.dirname, '../../bin/nuxtbuilder-run.mjs')

let scratch: string
let tmp: string
let appDir: string

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxtbuilder-run-test-'))
  tmp = path.join(scratch, 'tmp')
  appDir = path.join(scratch, 'apps', 'sample-app')
  fs.mkdirSync(tmp)
  fs.mkdirSync(appDir, { recursive: true })
})

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true })
})

function run(
  args: string[],
  { cwd = appDir, env = {} }: { cwd?: string; env?: NodeJS.ProcessEnv } = {}
): { status: number | null; stdout: string; stderr: string } {
  const base = { ...process.env }
  for (const name of [
    'APP_DIR',
    'PAGE',
    'NUXTBUILDER_RUN_DIR',
    'QUICKSTART_RUN_DIR',
    'SCREENSHOT_DIR'
  ]) {
    delete base[name]
  }
  const res = spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 20_000,
    // Ports nothing listens on, so `status` finds no dev server and no renderer.
    env: { ...base, TMPDIR: tmp, NUXT_DEV_URL: 'http://127.0.0.1:9', CDP_PORT: '9', ...env }
  })
  return { status: res.status, stdout: res.stdout, stderr: res.stderr }
}

function writeLog(runDir: string, text: string): void {
  fs.mkdirSync(runDir, { recursive: true })
  fs.writeFileSync(path.join(runDir, 'electron.log'), text)
}

// Each test starts Node once or twice; under a full parallel run that can take seconds.
describe('nuxtbuilder-run', { timeout: 30_000 }, () => {
  it('prints every command under its own name', () => {
    const { status, stdout } = run(['help'])
    expect(status).toBe(0)
    expect(stdout).toContain('usage: nuxtbuilder-run <command>')
    for (const command of [
      'up',
      'down',
      'status',
      'windows',
      'open',
      'ensure-electron',
      'ss [name]',
      'url',
      'goto <path>',
      'text [css-selector]',
      'click <css-selector>',
      'click-text <text>',
      'eval <js>',
      'invoke <channel> [json-arg...]',
      'console [ms]',
      'logs [nuxt|electron] [lines]'
    ]) {
      expect(stdout).toContain(`  ${command} `)
    }
  })

  it('prints the help and fails on an unknown command', () => {
    const { status, stdout } = run(['nope'])
    expect(status).toBe(1)
    expect(stdout).toContain('usage: nuxtbuilder-run <command>')
  })

  it('drives the app in the working directory, keeping its run state under its name', () => {
    writeLog(path.join(tmp, 'sample-app-run'), 'first\n[tray] registered build/trayTemplate.png\n')
    const { status, stdout } = run(['logs', 'electron', '5'])
    expect(status).toBe(0)
    expect(stdout).toContain('[tray] registered build/trayTemplate.png')
  })

  it('drives the app APP_DIR names, from any working directory', () => {
    writeLog(path.join(tmp, 'sample-app-run'), 'from APP_DIR\n')
    const { stdout } = run(['logs'], { cwd: scratch, env: { APP_DIR: 'apps/sample-app' } })
    expect(stdout).toContain('from APP_DIR')
  })

  it('keeps run state where NUXTBUILDER_RUN_DIR or the older QUICKSTART_RUN_DIR says', () => {
    const custom = path.join(scratch, 'custom-run')
    writeLog(custom, 'custom run dir\n')
    expect(run(['logs'], { env: { NUXTBUILDER_RUN_DIR: custom } }).stdout).toContain(
      'custom run dir'
    )
    expect(run(['logs'], { env: { QUICKSTART_RUN_DIR: custom } }).stdout).toContain(
      'custom run dir'
    )
  })

  it('reports an app that is not running, and its tray once the host logged it', () => {
    const notRunning = run(['status'])
    expect(notRunning.status).toBe(0)
    const { stdout } = notRunning
    expect(stdout).toContain('nuxt group -: not running')
    expect(stdout).toContain('electron group -: not running')
    expect(stdout).toContain('http://127.0.0.1:9: down')
    expect(stdout).toContain('renderer: no CDP page')
    expect(stdout).toContain('tray: none')

    writeLog(path.join(tmp, 'sample-app-run'), '[tray] registered build/trayTemplate.png\n')
    expect(run(['status']).stdout).toContain('tray: registered')
  })

  it('refuses to open a window when the app is not running', () => {
    const { status, stderr } = run(['open'])
    expect(status).toBe(1)
    expect(stderr).toContain('ERROR: not running (run `up` first)')
  })
})
