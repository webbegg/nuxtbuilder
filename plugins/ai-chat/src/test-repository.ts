// Real git repositories for the branch and worktree tests, in temporary folders.
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Runs git in `cwd` without a shell; answers its trimmed output. */
export const gitSync = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim()

export interface TestRepository {
  /** The temporary folder holding the repository (`project/`) and anything else. */
  scratch: string
  /** The repository's folder: branches `main` (checked out) and `feature`, and a subfolder `pkg`. */
  dir: string
  git: (...args: string[]) => string
  remove: () => Promise<void>
}

/**
 * A repository on `main` with `a.txt` and `pkg/index.js`, a `feature` branch one commit ahead,
 * and a remote-tracking branch `origin/remote-only` (at `feature`) whose remote is never
 * contacted. Each one is a copy of a template built once per test file (git is slow to start):
 * a test file removes it with `removeTestRepositoryTemplate` once its tests have run.
 */
export async function createTestRepository(prefix = 'ai-chat-git-'): Promise<TestRepository> {
  const template = await (templateRepository ??= buildTemplate())
  const scratch = await mkdtemp(join(tmpdir(), prefix))
  const dir = join(scratch, 'project')
  await cp(template, dir, { recursive: true })
  const git = (...args: string[]) => gitSync(dir, ...args)
  git('remote', 'set-url', 'origin', join(scratch, 'missing-remote'))
  return { scratch, dir, git, remove: () => rm(scratch, { recursive: true, force: true }) }
}

let templateRepository: Promise<string> | undefined

/** Removes the template the test file's repositories were copied from. */
export async function removeTestRepositoryTemplate(): Promise<void> {
  const template = templateRepository && (await templateRepository)
  templateRepository = undefined
  if (template) await rm(join(template, '..'), { recursive: true, force: true })
}

async function buildTemplate(): Promise<string> {
  const scratch = await mkdtemp(join(tmpdir(), 'ai-chat-git-template-'))
  const dir = join(scratch, 'project')
  await mkdir(join(dir, 'pkg'), { recursive: true })
  const git = (...args: string[]) => gitSync(dir, ...args)
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('config', 'commit.gpgsign', 'false')
  await writeFile(join(dir, 'a.txt'), 'main\n')
  await writeFile(join(dir, 'pkg', 'index.js'), '\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
  git('switch', '-q', '-c', 'feature')
  await writeFile(join(dir, 'a.txt'), 'feature\n')
  git('commit', '-q', '-am', 'feature')
  git('switch', '-q', 'main')
  git('remote', 'add', 'origin', join(scratch, 'missing-remote'))
  git('update-ref', 'refs/remotes/origin/remote-only', 'feature')
  git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/remote-only')
  return dir
}
