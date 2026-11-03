import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The `nuxtbuilder` bin, run as a process the way an app's package script runs it. The app's
// tools are stand-ins on the PATH that record how they were called.
const BIN = path.resolve(import.meta.dirname, '../../bin/nuxtbuilder.mjs')

const COMMANDS = [
  'dev',
  'dev:nuxt',
  'dev:electron',
  'start',
  'build',
  'build:nuxt',
  'build:electron',
  'build:unpack',
  'build:win',
  'build:mac',
  'build:linux',
  'preview',
  'postinstall',
  'lint',
  'typecheck'
]

let scratch: string
let toolDir: string
let record: string

beforeEach(() => {
  scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'nuxtbuilder-cli-test-'))
  toolDir = path.join(scratch, 'bin')
  record = path.join(scratch, 'calls.log')
  fs.mkdirSync(toolDir)
})

afterEach(() => {
  fs.rmSync(scratch, { recursive: true, force: true })
})

// A tool that appends `<name> <args> NUXT_DESKTOP=<value>` to the record, prints a line and
// exits with the code `<NAME>_EXIT` gives (0 by default).
function fakeTool(name: string): void {
  const file = path.join(toolDir, name)
  const variable = `${name.toUpperCase().replace(/-/g, '_')}_EXIT`
  fs.writeFileSync(
    file,
    `#!/bin/sh\necho "${name} $* NUXT_DESKTOP=$NUXT_DESKTOP" >> "${record}"\necho "${name} says hi"\nexit "\${${variable}:-0}"\n`,
    { mode: 0o755 }
  )
}

function run(
  args: string[],
  env: NodeJS.ProcessEnv = {}
): { status: number | null; stdout: string; stderr: string; calls: string[] } {
  const base = { ...process.env }
  delete base.NUXT_DESKTOP
  const res = spawnSync(process.execPath, [BIN, ...args], {
    cwd: scratch,
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...base, PATH: `${toolDir}${path.delimiter}${base.PATH}`, ...env }
  })
  const calls = fs.existsSync(record) ? fs.readFileSync(record, 'utf8').trim().split('\n') : []
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, calls }
}

describe('nuxtbuilder', { timeout: 30_000 }, () => {
  it('prints every command under its own name', () => {
    const { status, stdout } = run(['help'])
    expect(status).toBe(0)
    expect(stdout).toContain('usage: nuxtbuilder <command> [args]')
    for (const command of COMMANDS) expect(stdout).toMatch(new RegExp(`^  ${command} +\\S`, 'm'))
    expect(run([]).stdout).toBe(stdout)
  })

  it('prints the help and fails on an unknown command', () => {
    const { status, stdout, stderr } = run(['nope'])
    expect(status).toBe(1)
    expect(stderr).toContain('Unknown command: nope')
    expect(stdout).toContain('usage: nuxtbuilder <command> [args]')
  })

  it.skipIf(process.platform === 'win32')(
    'runs the app tools in order and exits with the first failing code',
    () => {
      for (const tool of ['nuxt', 'electron-vite', 'electron-builder']) fakeTool(tool)
      const ok = run(['build:unpack', '--publish', 'never'])
      expect(ok.status).toBe(0)
      expect(ok.stdout).toContain('electron-builder says hi')
      expect(ok.calls).toEqual([
        'nuxt build NUXT_DESKTOP=1',
        'electron-vite build NUXT_DESKTOP=',
        'electron-builder --dir --publish never NUXT_DESKTOP='
      ])

      fs.rmSync(record)
      const failed = run(['build:linux'], { ELECTRON_VITE_EXIT: '7' })
      expect(failed.status).toBe(7)
      expect(failed.calls).toEqual([
        'nuxt build NUXT_DESKTOP=1',
        'electron-vite build NUXT_DESKTOP='
      ])
    }
  )

  it.skipIf(process.platform === 'win32')(
    'runs nuxt prepare, then dev:nuxt and dev:electron together, prefixing their output',
    () => {
      for (const tool of ['nuxt', 'electron-vite']) fakeTool(tool)
      const { status, stdout, calls } = run(['dev'])
      expect(status).toBe(0)
      expect(stdout).toContain('dev:nuxt: nuxt says hi')
      expect(stdout).toContain('dev:electron: electron-vite says hi')
      expect(calls[0]).toBe('nuxt prepare NUXT_DESKTOP=')
      expect(calls.slice(1).sort()).toEqual([
        'electron-vite dev NUXT_DESKTOP=',
        'nuxt dev NUXT_DESKTOP='
      ])
    }
  )

  it('fails with a hint when the tool is not installed', () => {
    const { status, stderr } = run(['lint'], { PATH: toolDir })
    expect(status).not.toBe(0)
    expect(stderr).toMatch(/eslint/)
  })
})
