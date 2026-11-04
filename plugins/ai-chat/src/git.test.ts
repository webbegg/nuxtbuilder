// Every git command the plugin runs in a linked folder ignores what the folder's repository
// and the app's environment could make it run or read instead: hooks, the file-system
// monitor, diff text converters and inherited `GIT_*` variables.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fileDiff, snapshot } from './checkpoint'
import { listEntries } from './entries'

const scratch: string[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ai-chat-git-test-'))
  scratch.push(dir)
  return dir
}

const run = (dir: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString()

/** A repository with one commit of `a.txt`, and a program that leaves `marker` when it runs. */
function repository() {
  const dir = tempDir()
  run(dir, 'init', '-q')
  run(dir, 'config', 'user.email', 'test@example.com')
  run(dir, 'config', 'user.name', 'Test')
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  run(dir, 'add', '-A')
  run(dir, 'commit', '-q', '-m', 'init')
  const marker = join(tempDir(), 'ran')
  const program = join(tempDir(), 'program.sh')
  writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat "$1" 2>/dev/null\n`)
  chmodSync(program, 0o755)
  return { dir, marker, program }
}

describe.skipIf(process.platform === 'win32')('git in a linked folder', () => {
  it("never runs the repository's file-system monitor", async () => {
    const { dir, marker, program } = repository()
    run(dir, 'config', 'core.fsmonitor', program)
    writeFileSync(join(dir, 'a.txt'), 'two\n')

    expect(await snapshot(dir)).toMatch(/^[0-9a-f]{40}$/)
    await listEntries(dir)
    expect(existsSync(marker)).toBe(false)
  })

  it("never runs the repository's diff text converters", async () => {
    const { dir, marker, program } = repository()
    run(dir, 'config', 'diff.evil.textconv', program)
    writeFileSync(join(dir, '.gitattributes'), '*.txt diff=evil\n')
    const before = (await snapshot(dir))!
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    const after = (await snapshot(dir))!

    expect(await fileDiff(dir, before, after, 'a.txt')).toContain('+two')
    expect(await fileDiff(dir, before, after)).toContain('+two')
    expect(existsSync(marker)).toBe(false)
  })

  it('ignores the git variables the app inherited', async () => {
    const { dir } = repository()
    const other = tempDir()
    run(other, 'init', '-q')
    const excludes = join(tempDir(), 'excludes')
    writeFileSync(excludes, '*\n')
    vi.stubEnv('GIT_DIR', join(other, '.git'))
    vi.stubEnv('GIT_CONFIG_COUNT', '1')
    vi.stubEnv('GIT_CONFIG_KEY_0', 'core.excludesFile')
    vi.stubEnv('GIT_CONFIG_VALUE_0', excludes)
    writeFileSync(join(dir, 'new.txt'), 'new\n')

    const stubbed = await snapshot(dir)
    const listed = await listEntries(dir)
    vi.unstubAllEnvs()

    expect(stubbed).toBe(await snapshot(dir))
    expect(listed).toContainEqual({ path: 'new.txt', kind: 'file' })
  })
})
