// Ported from cclient's `main/entries.test.js`, plus the file limit and the cache.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createEntriesSearch, listEntries, rankEntries } from './entries'
import type { MentionEntry } from './mentions'

const scratch: string[] = []

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A new empty folder, removed after the test, and a writer of files in it. */
function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'ai-chat-entries-test-'))
  scratch.push(dir)
  const write = (path: string, text = 'x\n') => {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  return { dir, write, git }
}

describe('listEntries', () => {
  it('lists tracked and untracked files and their folders, without ignored ones, in a git repo', async () => {
    const { dir, write, git } = folder()
    git('init', '-q')
    write('.gitignore', 'dist/\n')
    write('src/main/app.js')
    git('add', '-A')
    write('src/new file.js')
    write('dist/bundle.js')

    expect(await listEntries(dir)).toEqual([
      { path: 'src', kind: 'directory' },
      { path: 'src/main', kind: 'directory' },
      { path: '.gitignore', kind: 'file' },
      { path: 'src/main/app.js', kind: 'file' },
      { path: 'src/new file.js', kind: 'file' }
    ])
  })

  it('walks a plain folder, skipping .git and node_modules', async () => {
    const { dir, write } = folder()
    write('notes.md')
    write('docs/guide.md')
    write('node_modules/pkg/index.js')

    expect(await listEntries(dir)).toEqual([
      { path: 'docs', kind: 'directory' },
      { path: 'docs/guide.md', kind: 'file' },
      { path: 'notes.md', kind: 'file' }
    ])
  })

  it("doesn't follow links out of a plain folder", async () => {
    const outside = folder()
    outside.write('secret.txt')
    const { dir, write } = folder()
    write('notes.md')
    symlinkSync(outside.dir, join(dir, 'elsewhere'))
    symlinkSync(join(outside.dir, 'secret.txt'), join(dir, 'secret.txt'))

    expect(await listEntries(dir)).toEqual([{ path: 'notes.md', kind: 'file' }])
  })

  it('lists at most the file limit, in a git repo and in a plain folder', async () => {
    const plain = folder()
    for (const name of ['a', 'b', 'c', 'd']) plain.write(`${name}.txt`)
    const repo = folder()
    repo.git('init', '-q')
    for (const name of ['a', 'b', 'c', 'd']) repo.write(`${name}.txt`)

    expect(await listEntries(plain.dir, { maxEntries: 3 })).toHaveLength(3)
    expect(await listEntries(repo.dir, { maxEntries: 3 })).toHaveLength(3)
  })
})

const entries: MentionEntry[] = [
  { path: 'src', kind: 'directory' },
  { path: 'src/main', kind: 'directory' },
  { path: 'src/main/claude.js', kind: 'file' },
  { path: 'src/main/claudeEvents.js', kind: 'file' },
  { path: 'docs/claude-notes.md', kind: 'file' },
  { path: 'README.md', kind: 'file' },
  { path: 'src/renderer/src/chat/clock.js', kind: 'file' }
]

const paths = (list: MentionEntry[]) => list.map(entry => entry.path)

describe('rankEntries', () => {
  it('ranks basename prefix matches first, then basename, path and fuzzy matches', () => {
    expect(paths(rankEntries(entries, 'claude', 10))).toEqual([
      'src/main/claude.js',
      'docs/claude-notes.md',
      'src/main/claudeEvents.js'
    ])
    expect(paths(rankEntries(entries, 'main/cl', 10))).toEqual([
      'src/main/claude.js',
      'src/main/claudeEvents.js'
    ])
    expect(paths(rankEntries(entries, 'clk', 10))).toEqual(['src/renderer/src/chat/clock.js'])
  })

  it('shows the shallowest entries for an empty query, up to the limit', () => {
    expect(paths(rankEntries(entries, '', 3))).toEqual(['src', 'README.md', 'src/main'])
  })
})

describe('createEntriesSearch', () => {
  it('ranks the entries of the folder it is given', async () => {
    const { dir, write } = folder()
    write('src/claude.js')
    write('README.md')

    const { search } = createEntriesSearch()
    expect(await search(dir, 'cla')).toEqual([{ path: 'src/claude.js', kind: 'file' }])
  })

  it('reuses a folder\'s listing for 5 seconds, then lists it again', async () => {
    const { dir, write } = folder()
    write('first.md')
    let now = 1_000
    const { search } = createEntriesSearch({ now: () => now })

    expect(paths(await search(dir, ''))).toEqual(['first.md'])
    write('second.md')
    now += 5_000
    expect(paths(await search(dir, ''))).toEqual(['first.md'])
    now += 1
    expect(paths(await search(dir, ''))).toEqual(['first.md', 'second.md'])
  })

  it('lists another folder at once', async () => {
    const one = folder()
    one.write('one.md')
    const two = folder()
    two.write('two.md')
    const { search } = createEntriesSearch({ now: () => 0 })

    expect(paths(await search(one.dir, ''))).toEqual(['one.md'])
    expect(paths(await search(two.dir, ''))).toEqual(['two.md'])
  })

  it('answers at most the limit it is given, 50 by default', async () => {
    const { dir, write } = folder()
    for (let index = 0; index < 60; index++) write(`file-${index}.md`)
    const { search } = createEntriesSearch()

    expect(await search(dir, 'file')).toHaveLength(50)
    expect(await search(dir, 'file', 5)).toHaveLength(5)
  })
})
