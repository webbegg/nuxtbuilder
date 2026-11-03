// Ported from cclient's `src/main/worktrees.test.js`, plus removing a chat's worktree.
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gitSync, createTestRepository, removeTestRepositoryTemplate, type TestRepository } from './test-repository'
import { createWorktree, removeWorktree } from './worktrees'

let repo: TestRepository
let root: string

beforeEach(async () => {
  repo = await createTestRepository('ai-chat-worktrees-')
  root = join(repo.scratch, 'data', 'worktrees')
})

afterEach(() => repo.remove())
afterAll(removeTestRepositoryTemplate)

describe('createWorktree', () => {
  it('creates a new branch from the base in a worktree under the root', async () => {
    const worktree = await createWorktree(repo.dir, 'feature', root)

    expect(worktree.branch).toMatch(/^ai-chat\/[0-9a-f]{8}$/)
    expect(worktree.base).toBe('feature')
    expect(worktree.commit).toBe(repo.git('rev-parse', 'feature'))
    expect(worktree.path).toBe(join(root, 'project', worktree.branch.replace('/', '-')))
    expect(worktree.cwd).toBe(worktree.path)
    expect(await readFile(join(worktree.path, 'a.txt'), 'utf8')).toBe('feature\n')
    expect(gitSync(worktree.path, 'branch', '--show-current')).toBe(worktree.branch)
    // The user's checkout is left as it was.
    expect(repo.git('branch', '--show-current')).toBe('main')
    expect(await readFile(join(repo.dir, 'a.txt'), 'utf8')).toBe('main\n')
  })

  it('gives a remote base a branch without an upstream', async () => {
    const worktree = await createWorktree(repo.dir, 'origin/remote-only', root)

    expect(await readFile(join(worktree.path, 'a.txt'), 'utf8')).toBe('feature\n')
    expect(() => gitSync(worktree.path, 'rev-parse', '--abbrev-ref', '@{upstream}')).toThrow()
  })

  it('maps a subfolder of the repository to the same subfolder in the worktree', async () => {
    const worktree = await createWorktree(join(repo.dir, 'pkg'), 'main', root)

    expect(worktree.cwd).toBe(join(worktree.path, 'pkg'))
    expect(existsSync(join(worktree.cwd, 'index.js'))).toBe(true)
  })

  it('refuses a base that is not a listed branch and creates nothing', async () => {
    for (const base of ['nope', '--detach', 'HEAD~1']) {
      await expect(createWorktree(repo.dir, base, root)).rejects.toThrow(`Unknown branch "${base}".`)
    }
    expect(existsSync(root)).toBe(false)
    expect(repo.git('branch', '--list', 'ai-chat/*')).toBe('')
  })

  it('needs a git repository', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'ai-chat-worktrees-plain-'))
    try {
      await expect(createWorktree(plain, 'main', join(plain, 'wt'))).rejects.toThrow(
        'A worktree needs a git repository.'
      )
    } finally {
      await rm(plain, { recursive: true, force: true })
    }
  })
})

describe('removeWorktree', () => {
  it('removes the worktree and its branch when nothing was committed to it', async () => {
    const worktree = await createWorktree(repo.dir, 'main', root)
    await writeFile(join(worktree.path, 'a.txt'), 'uncommitted\n')

    await removeWorktree(repo.dir, worktree)

    expect(existsSync(worktree.path)).toBe(false)
    expect(repo.git('worktree', 'list', '--porcelain')).not.toContain(worktree.path)
    expect(repo.git('branch', '--list', worktree.branch)).toBe('')
  })

  it('keeps the branch when it has commits of its own', async () => {
    const worktree = await createWorktree(repo.dir, 'main', root)
    await writeFile(join(worktree.path, 'a.txt'), 'work\n')
    gitSync(worktree.path, 'commit', '-q', '-am', 'work')

    await removeWorktree(repo.dir, worktree)

    expect(existsSync(worktree.path)).toBe(false)
    expect(repo.git('log', '-1', '--format=%s', worktree.branch)).toBe('work')
  })

  it('still removes the worktree folder once the repository is gone', async () => {
    const worktree = await createWorktree(repo.dir, 'main', root)
    await rm(repo.dir, { recursive: true, force: true })

    await removeWorktree(repo.dir, worktree)

    expect(existsSync(worktree.path)).toBe(false)
  })
})
