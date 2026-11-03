// The branches of a linked folder, in the main process: list, switch and create. Ported from
// cclient's `src/main/branches.js` and `git.js`. Git runs without a shell, with its arguments
// as a list, and only on names that are listed branches or that git accepts as new ones.
import { execFile } from 'node:child_process'
import { branchNameProblem, type Branch, type BranchList } from './workspace'

/** Settings that keep the repository's own hooks and file-system monitor from running. */
const SAFE_CONFIG = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false']

/**
 * The environment git runs with: the process's, without the inherited `GIT_*` variables, which
 * could point it at another repository, index or work tree, or change how it reads paths.
 */
function gitEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const name of Object.keys(env)) if (name.startsWith('GIT_')) delete env[name]
  return env
}

/**
 * Runs git in `cwd` without a shell, without the repository's hooks and without inherited
 * `GIT_*` variables, and resolves with its output. A failure rejects with git's own message
 * (its stderr), so it can be shown as is.
 */
export function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...SAFE_CONFIG, ...args],
      { cwd, env: gitEnvironment(), maxBuffer: 16 * 1024 * 1024, timeout: 60_000, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) reject(new Error(String(stderr ?? '').trim() || error.message))
        else resolve(String(stdout))
      }
    )
  })
}

/**
 * The branches of the repository `cwd` is in: the current branch first, then the local ones,
 * then the remote-tracking ones. `null` when `cwd` is not inside a git repository.
 */
export async function listBranches(cwd: string): Promise<BranchList | null> {
  try {
    await git(cwd, ['rev-parse', '--git-dir'])
  } catch {
    return null
  }
  const current = (await git(cwd, ['branch', '--show-current'])).trim() || null
  const output = await git(cwd, [
    'for-each-ref',
    '--format=%(refname)%00%(refname:short)',
    'refs/heads',
    'refs/remotes'
  ])
  const branches: Branch[] = output
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\0') as [string, string])
    .filter(([ref]) => !ref.endsWith('/HEAD'))
    .map(([ref, name]) => ({ name, remote: ref.startsWith('refs/remotes/') }))
  const rank = (branch: Branch) =>
    branch.name === current && !branch.remote ? 0 : branch.remote ? 2 : 1
  return { current, branches: branches.sort((a, b) => rank(a) - rank(b)) }
}

/** Switches `cwd` to the listed branch `name`; a remote branch gets a local tracking branch. */
export async function switchBranch(cwd: string, name: string): Promise<void> {
  const branch = (await listBranches(cwd))?.branches.find((entry) => entry.name === name)
  if (!branch) throw new Error(`Unknown branch "${name}".`)
  await git(cwd, branch.remote ? ['switch', '--track', branch.name] : ['switch', branch.name])
}

/** Creates branch `name` from the current one in `cwd` and switches to it. */
export async function createBranch(cwd: string, name: string): Promise<void> {
  const invalid = new Error(`"${name}" is not a valid branch name.`)
  if (branchNameProblem(name) !== undefined) throw invalid
  await git(cwd, ['check-ref-format', '--branch', name]).catch(() => {
    throw invalid
  })
  await git(cwd, ['switch', '-c', name])
}
