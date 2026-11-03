// The branches of a linked folder, in the main process: list, switch and create. Ported from
// cclient's `src/main/branches.js`. Git runs through `git.ts`, and only on names that are listed
// branches or that git accepts as new ones.
import { git } from './git'
import { branchNameProblem, type Branch, type BranchList } from './workspace'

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
