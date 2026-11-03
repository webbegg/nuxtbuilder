// Ported from cclient's `src/main/branches.test.js`, on real repositories in temporary folders.
import { existsSync } from 'node:fs'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBranch, listBranches, switchBranch } from './branches'
import { createTestRepository, removeTestRepositoryTemplate, type TestRepository } from './test-repository'

let repo: TestRepository

beforeEach(async () => {
  repo = await createTestRepository('ai-chat-branches-')
})

afterEach(() => repo.remove())
afterAll(removeTestRepositoryTemplate)

describe('listBranches', () => {
  it('lists the current branch, then local and remote branches, skipping origin/HEAD', async () => {
    expect(await listBranches(repo.dir)).toEqual({
      current: 'main',
      branches: [
        { name: 'main', remote: false },
        { name: 'feature', remote: false },
        { name: 'origin/remote-only', remote: true }
      ]
    })
  })

  it('answers null for a folder that is not a git repository', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'ai-chat-branches-plain-'))
    try {
      expect(await listBranches(plain)).toBeNull()
    } finally {
      await rm(plain, { recursive: true, force: true })
    }
  })

  it('has no current branch on a detached HEAD', async () => {
    repo.git('switch', '-q', '--detach', 'main')

    expect((await listBranches(repo.dir))?.current).toBeNull()
  })
})

describe('switchBranch', () => {
  it('switches to a local branch and tracks a remote one', async () => {
    await switchBranch(repo.dir, 'feature')
    expect(repo.git('branch', '--show-current')).toBe('feature')

    await switchBranch(repo.dir, 'origin/remote-only')
    expect(repo.git('branch', '--show-current')).toBe('remote-only')
    expect(repo.git('rev-parse', '--abbrev-ref', 'remote-only@{upstream}')).toBe(
      'origin/remote-only'
    )
  })

  it("rejects with git's own error when local changes would be overwritten, keeping them", async () => {
    await writeFile(join(repo.dir, 'a.txt'), 'local edit\n')

    await expect(switchBranch(repo.dir, 'feature')).rejects.toThrow(/would be overwritten/)
    expect(repo.git('branch', '--show-current')).toBe('main')
    expect(await readFile(join(repo.dir, 'a.txt'), 'utf8')).toBe('local edit\n')
  })

  it('refuses names that are not listed branches, including option-like ones', async () => {
    await expect(switchBranch(repo.dir, 'missing')).rejects.toThrow('Unknown branch "missing".')
    await expect(switchBranch(repo.dir, '--orphan=x')).rejects.toThrow(/Unknown branch/)
    await expect(switchBranch(repo.dir, 'HEAD~1')).rejects.toThrow(/Unknown branch/)
    expect(repo.git('branch', '--show-current')).toBe('main')
  })
})

describe('createBranch', () => {
  it('creates and switches to a new branch from the current one', async () => {
    await createBranch(repo.dir, 'feat/new-thing')

    expect(repo.git('branch', '--show-current')).toBe('feat/new-thing')
    expect(repo.git('rev-parse', 'feat/new-thing')).toBe(repo.git('rev-parse', 'main'))
  })

  it.each(['bad name', '-f', '--orphan', 'a..b', '..', 'x@{1}', 'ends.lock', 'trailing/', '', '@'])(
    'refuses %j and stays on main',
    async (name) => {
      await expect(createBranch(repo.dir, name)).rejects.toThrow(
        `"${name}" is not a valid branch name.`
      )
      expect(repo.git('branch', '--show-current')).toBe('main')
    }
  )

  it('refuses a branch that exists already', async () => {
    await expect(createBranch(repo.dir, 'feature')).rejects.toThrow(/already exists/)
    expect(repo.git('branch', '--show-current')).toBe('main')
  })
})

describe('the git it runs', () => {
  afterEach(() => vi.unstubAllEnvs())

  it("ignores inherited GIT_* variables that point at another repository", async () => {
    const other = await createTestRepository('ai-chat-branches-other-')
    try {
      other.git('switch', '-q', 'feature')
      vi.stubEnv('GIT_DIR', join(other.dir, '.git'))
      vi.stubEnv('GIT_WORK_TREE', other.dir)
      vi.stubEnv('GIT_INDEX_FILE', join(other.dir, '.git', 'index'))

      expect((await listBranches(repo.dir))?.current).toBe('main')
      await createBranch(repo.dir, 'mine')
    } finally {
      vi.unstubAllEnvs()
      await other.remove()
    }
    expect(repo.git('branch', '--show-current')).toBe('mine')
  })

  it("never runs the repository's hooks", async () => {
    const hook = join(repo.dir, '.git', 'hooks', 'post-checkout')
    const ran = join(repo.scratch, 'hook-ran')
    await writeFile(hook, `#!/bin/sh\ntouch "${ran}"\n`)
    await chmod(hook, 0o755)

    await switchBranch(repo.dir, 'feature')

    expect(repo.git('branch', '--show-current')).toBe('feature')
    expect(existsSync(ran)).toBe(false)
  })
})
