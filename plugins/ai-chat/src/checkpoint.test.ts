// Ported from cclient's `src/main/checkpoint.test.js`: each test builds a real git repository
// in a temporary directory.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { changedFiles, fileDiff, MAX_DIFF_CHARS, snapshot } from './checkpoint'

const directories: string[] = []

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'ai-chat-checkpoint-test-'))
  directories.push(dir)
  return dir
}

const run = (dir: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString()

function repoWithCommit(): string {
  const dir = tempDir()
  run(dir, 'init', '-q')
  run(dir, 'config', 'user.email', 'test@example.com')
  run(dir, 'config', 'user.name', 'Test')
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src', 'a.txt'), 'one\ntwo\nthree\n')
  writeFileSync(join(dir, 'removed.txt'), 'bye\n')
  writeFileSync(join(dir, '.gitignore'), 'ignored.txt\n')
  run(dir, 'add', '-A')
  run(dir, 'commit', '-q', '-m', 'init')
  return dir
}

/** A snapshot of `dir`, failing the test when there is none. */
async function tree(dir: string): Promise<string> {
  const id = await snapshot(dir)
  if (id === null) throw new Error(`no snapshot of ${dir}`)
  return id
}

describe('checkpoint', () => {
  it('lists files changed between two snapshots, including untracked and deleted ones', async () => {
    const dir = repoWithCommit()
    const before = await tree(dir)

    writeFileSync(join(dir, 'src', 'a.txt'), 'one\nTWO\nthree\nfour\n')
    writeFileSync(join(dir, 'src', 'new.txt'), 'hello\n')
    writeFileSync(join(dir, 'ignored.txt'), 'secret\n')
    rmSync(join(dir, 'removed.txt'))
    const after = await tree(dir)

    expect(await changedFiles(dir, before, after)).toEqual([
      { path: 'removed.txt', additions: 0, deletions: 1 },
      { path: 'src/a.txt', additions: 2, deletions: 1 },
      { path: 'src/new.txt', additions: 1, deletions: 0 }
    ])
  })

  it('does not touch the repository index or working tree', async () => {
    const dir = repoWithCommit()
    writeFileSync(join(dir, 'untracked.txt'), 'x\n')
    writeFileSync(join(dir, 'src', 'a.txt'), 'staged\n')
    run(dir, 'add', 'src/a.txt')
    const status = () => run(dir, 'status', '--porcelain')
    const staged = () => run(dir, 'diff', '--cached', '--name-only')
    const statusBefore = status()
    const stagedBefore = staged()

    await snapshot(dir)

    expect(status()).toBe(statusBefore)
    expect(staged()).toBe(stagedBefore)
  })

  // Git re-reads a file whose stat matches the index only when the file is not older than the
  // index file ("racy git"), so the copied index must keep the real index's time.
  it('sees an edit that keeps the size and time of a file the index recorded', async () => {
    const dir = repoWithCommit()
    run(dir, 'config', 'core.trustctime', 'false')
    const file = join(dir, 'src', 'a.txt')
    // A whole second, so the index records exactly the time set again below.
    const mtime = new Date('2020-01-01T00:00:00Z')
    utimesSync(file, mtime, mtime)
    run(dir, 'add', '-A')
    const before = await tree(dir)

    writeFileSync(file, 'one\nTWO\nthree\n')
    utimesSync(file, mtime, mtime)
    utimesSync(join(dir, '.git', 'index'), mtime, mtime)

    expect(await tree(dir)).not.toBe(before)
  })

  it('makes paths relative to a working folder below the repository root', async () => {
    const dir = repoWithCommit()
    const folder = join(dir, 'src')
    const before = await tree(folder)
    writeFileSync(join(folder, 'a.txt'), 'changed\n')
    writeFileSync(join(dir, 'outside.txt'), 'not in the folder\n')
    const after = await tree(folder)

    expect(await changedFiles(folder, before, after)).toEqual([
      { path: 'a.txt', additions: 1, deletions: 3 }
    ])
  })

  it('returns a unified diff for one file', async () => {
    const dir = repoWithCommit()
    const before = await tree(dir)
    writeFileSync(join(dir, 'src', 'a.txt'), 'one\nTWO\nthree\n')
    writeFileSync(join(dir, 'src', 'other.txt'), 'other\n')
    const after = await tree(dir)

    const diff = await fileDiff(dir, before, after, 'src/a.txt')

    expect(diff).toMatch(/-two\n\+TWO\n/)
    expect(diff).not.toMatch(/other\.txt/)
  })

  it('returns the whole diff when no file is named', async () => {
    const dir = repoWithCommit()
    const before = await tree(dir)
    writeFileSync(join(dir, 'src', 'a.txt'), 'one\nTWO\nthree\n')
    writeFileSync(join(dir, 'src', 'other.txt'), 'other\n')
    const after = await tree(dir)

    const diff = await fileDiff(dir, before, after)

    expect(diff).toMatch(/-two\n\+TWO\n/)
    expect(diff).toMatch(/\+\+\+ b\/src\/other\.txt/)
  })

  it('reads a file name as a literal path, not a pattern', async () => {
    const dir = repoWithCommit()
    const before = await tree(dir)
    writeFileSync(join(dir, 'src', 'a.txt'), 'changed\n')
    const after = await tree(dir)

    expect(await fileDiff(dir, before, after, 'src/*.txt')).toBe('')
  })

  it('caps a large diff and says it was cut', async () => {
    const dir = repoWithCommit()
    const before = await tree(dir)
    writeFileSync(join(dir, 'big.txt'), `${'x'.repeat(99)}\n`.repeat(3_000))
    const after = await tree(dir)

    const diff = await fileDiff(dir, before, after, 'big.txt')

    expect(diff).toHaveLength(MAX_DIFF_CHARS + '\n… (diff truncated)'.length)
    expect(diff.endsWith('\n… (diff truncated)')).toBe(true)
  })

  it('reports binary files with null counts', async () => {
    const dir = repoWithCommit()
    const before = await tree(dir)
    writeFileSync(join(dir, 'image.bin'), Buffer.from([0, 1, 2, 0, 255]))
    const after = await tree(dir)

    expect(await changedFiles(dir, before, after)).toEqual([
      { path: 'image.bin', additions: null, deletions: null }
    ])
  })

  it('returns null outside a git repository', async () => {
    expect(await snapshot(tempDir())).toBeNull()
  })

  it('rejects revisions that are not object ids', async () => {
    const dir = repoWithCommit()
    const id = await tree(dir)
    await expect(fileDiff(dir, '--output=/tmp/x', id, 'src/a.txt')).rejects.toThrow(
      /Invalid snapshot/
    )
    await expect(changedFiles(dir, id, 'HEAD')).rejects.toThrow(/Invalid snapshot/)
  })
})
