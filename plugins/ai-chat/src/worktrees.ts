// A chat's own worktree, in the main process: created in the plugin's data directory so the
// chat's changes leave the user's checkout alone. Ported from cclient's `src/main/worktrees.js`,
// plus removing it again when its chat is deleted.
import { randomBytes } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { listBranches } from './branches'
import { git } from './git'
import type { ChatWorktree } from './workspace'

/** The branches the plugin creates for worktrees: `ai-chat/<8 hex digits>`. */
export const WORKTREE_BRANCH = /^ai-chat\/[0-9a-f]{8}$/

/** The folders the plugin checks those branches out in: `ai-chat-<8 hex digits>`. */
const WORKTREE_FOLDER = /^ai-chat-[0-9a-f]{8}$/

/**
 * Creates a worktree for a chat working in `cwd`: a new `ai-chat/<8 hex>` branch from the
 * listed branch `base`, checked out in `<root>/<repository>/ai-chat-<8 hex>`. Its `cwd` is the
 * folder inside the worktree that matches `cwd`.
 */
export async function createWorktree(cwd: string, base: string, root: string): Promise<ChatWorktree> {
  let top: string
  let prefix: string
  try {
    top = (await git(cwd, ['rev-parse', '--show-toplevel'])).trim()
    prefix = (await git(cwd, ['rev-parse', '--show-prefix'])).trim()
  } catch {
    throw new Error('A worktree needs a git repository.')
  }
  const listed = (await listBranches(cwd))?.branches.some((branch) => branch.name === base)
  if (!listed) throw new Error(`Unknown branch "${base}".`)

  const commit = (await git(cwd, ['rev-parse', '--verify', `${base}^{commit}`])).trim()
  const branch = `ai-chat/${randomBytes(4).toString('hex')}`
  const path = join(root, basename(top), branch.replace('/', '-'))
  // No upstream: the chat's branch must not pull from or push to its base branch.
  await git(cwd, ['worktree', 'add', '--no-track', '-b', branch, '--', path, commit])
  const folder = prefix ? join(path, prefix.replace(/\/$/, '')) : path
  return { branch, base, commit, path, cwd: folder }
}

/**
 * Removes `worktree` from the repository `repository` is in, with any changes not committed
 * in it, and deletes its branch unless something was committed to it: commits are never lost.
 * Its folder goes even when the repository is gone.
 */
export async function removeWorktree(repository: string, worktree: ChatWorktree): Promise<void> {
  // The repository may be gone or moved: the folder is removed below all the same.
  await git(repository, ['worktree', 'remove', '--force', '--force', worktree.path]).catch(() => {})
  await rm(worktree.path, { recursive: true, force: true })
  await git(repository, ['worktree', 'prune']).catch(() => {})
  if (!WORKTREE_BRANCH.test(worktree.branch)) return
  // Deleted only while it still points at the commit it was created at.
  await git(repository, ['update-ref', '-d', `refs/heads/${worktree.branch}`, worktree.commit]).catch(
    () => {}
  )
}

/** The folders right below `folder` that are folders, not links (none when it is missing). */
async function subfolders(folder: string): Promise<string[]> {
  const items = await readdir(folder, { withFileTypes: true }).catch(() => [])
  return items.filter((item) => item.isDirectory()).map((item) => join(folder, item.name))
}

/**
 * Removes the worktrees the plugin created in `root` (`<root>/<repository>/ai-chat-<8 hex>`,
 * no link followed) whose folder is not in `keep`, with any changes not committed in them, and
 * prunes them from their repository. Nothing else in `root` is touched; their branches stay.
 */
export async function removeWorktreesExcept(root: string, keep: Set<string>): Promise<void> {
  for (const repositoryFolder of await subfolders(root)) {
    for (const path of await subfolders(repositoryFolder)) {
      if (!WORKTREE_FOLDER.test(basename(path)) || keep.has(path)) continue
      // The repository the worktree belongs to, from the worktree itself.
      const repository = await git(path, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
        .then((output) => output.trim())
        .catch(() => undefined)
      if (repository) {
        await git(repository, ['worktree', 'remove', '--force', '--force', path]).catch(() => {})
      }
      await rm(path, { recursive: true, force: true })
      if (repository) await git(repository, ['worktree', 'prune']).catch(() => {})
    }
  }
}
