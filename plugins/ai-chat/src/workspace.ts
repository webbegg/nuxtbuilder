// A linked chat's git workspace: the branches of its folder and its branch mode, shared by the
// main module and the chat page, so it stays free of Nuxt, Node and Electron imports. A chat
// works in its linked folder as it is checked out (`local`), or in a worktree of its own that
// the plugin creates in its data directory (`worktree`), so Claude's changes leave the user's
// checkout alone.
import type { ChatLink } from './linking'

export const WORKSPACE_CHANNELS = {
  /** Lists the branches of a chat's folder (chat id); answers a `BranchList`, or `null`. */
  branches: 'plugin:ai-chat:branches',
  /** Switches a chat's folder to a listed branch (`BranchRequest`); answers its `BranchList`. */
  switchBranch: 'plugin:ai-chat:switch-branch',
  /** Creates a branch and switches to it (`BranchRequest`); answers its `BranchList`. */
  createBranch: 'plugin:ai-chat:create-branch',
  /** Sets a linked chat's branch mode before its first turn (`ModeRequest`); answers its `ChatLink`. */
  setMode: 'plugin:ai-chat:set-branch-mode'
} as const

/** Where a linked chat works: its folder as checked out, or a worktree of its own. */
export type BranchMode = 'local' | 'worktree'

export const BRANCH_MODES: readonly BranchMode[] = ['local', 'worktree']

export const isBranchMode = (value: unknown): value is BranchMode =>
  BRANCH_MODES.includes(value as BranchMode)

const BRANCH_MODE_LABELS: Record<BranchMode, { label: string; icon: string }> = {
  local: { label: 'Current checkout', icon: 'i-lucide-folder-git-2' },
  worktree: { label: 'New worktree', icon: 'i-lucide-git-fork' }
}

/** The branch modes as the page's select lists them. */
export const branchModeItems = () =>
  BRANCH_MODES.map((value) => ({ value, ...BRANCH_MODE_LABELS[value] }))

/** One branch of a repository: a local branch or a remote-tracking one (`origin/name`). */
export interface Branch {
  name: string
  remote: boolean
}

/** A folder's branches: the current one first, then the local ones, then the remote ones. */
export interface BranchList {
  /** The checked-out branch; `null` on a detached HEAD. */
  current: string | null
  branches: Branch[]
}

/** The worktree the plugin created for a chat, saved with the chat's link. */
export interface ChatWorktree {
  /** The chat's own branch, checked out in the worktree. */
  branch: string
  /** The branch it was created from. */
  base: string
  /** The commit it was created at: a branch still there was never committed to. */
  commit: string
  /** The worktree's folder, inside the plugin's data directory. */
  path: string
  /** The folder the chat works in: the one inside the worktree that matches the linked folder. */
  cwd: string
}

/** What `switchBranch` and `createBranch` take. */
export interface BranchRequest {
  chatId: string
  name: string
}

/** What `setMode` takes: `base` is the branch a new worktree starts from (the current one unless given). */
export interface ModeRequest {
  chatId: string
  mode: BranchMode
  base?: string
}

/** The branch mode of a linked chat. */
export const branchModeOf = (link: ChatLink): BranchMode => (link.worktree ? 'worktree' : 'local')

/** The folder a linked chat works in: its worktree's, or else its linked folder. */
export const workingFolderOf = (link: ChatLink): string => link.worktree?.cwd ?? link.folder

/** The longest branch name the plugin accepts. */
const MAX_BRANCH_NAME = 200

/**
 * Why `name` can't be a new branch's name, or `undefined` when git may still accept it: the
 * main module then asks `git check-ref-format --branch`. Option-like names never reach git.
 */
export function branchNameProblem(name: unknown): string | undefined {
  if (typeof name !== 'string') return 'The branch name is missing.'
  const invalid = `"${name}" is not a valid branch name.`
  if (name.length === 0 || name.length > MAX_BRANCH_NAME) return invalid
  if (name.startsWith('-') || name.includes('..') || name.includes('@{') || name === '@') {
    return invalid
  }
  // Whitespace and control characters are never part of a branch name.
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(name)) return invalid
  return undefined
}

/**
 * The branch picker's search: a case-insensitive substring match, plus the name to create
 * when the typed one is not a local branch yet. Ported from cclient's `chat/branches.js`.
 */
export function filterBranches(
  branches: Branch[],
  query: string
): { matches: Branch[]; create: string | null } {
  const text = query.trim()
  if (!text) return { matches: branches, create: null }
  const needle = text.toLowerCase()
  const matches = branches.filter((branch) => branch.name.toLowerCase().includes(needle))
  const exists = branches.some((branch) => !branch.remote && branch.name === text)
  return { matches, create: exists ? null : text }
}
