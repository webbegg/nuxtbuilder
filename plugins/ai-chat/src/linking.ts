// Linking a folder to a chat: the channels and what travels on them, shared by the main
// module and the chat page, so it stays free of Nuxt, Node and Electron imports. A new chat is
// unlinked (no folder, only the app's actions); a linked chat runs in its folder with Claude Code's tools,
// in the access mode the user picked, and asks before each action that mode doesn't allow.
import { ACCESS_MODES, isAccessMode, type AccessMode } from './access'
import { isChatId } from './chat'
import type { ChatWorktree } from './workspace'

export const LINK_CHANNELS = {
  /**
   * Asks the user for a folder (the main module opens the folder picker) and links it to the
   * chat whose id it is given. Answers the `ChatLink`, or `null` when the user cancels.
   */
  link: 'plugin:ai-chat:link-folder',
  /** Sets a linked chat's access mode (`AccessRequest`); answers its `ChatLink`. */
  setAccess: 'plugin:ai-chat:set-access'
} as const

/** A linked chat's folder and access mode, saved with the chat. */
export interface ChatLink {
  /** The absolute path of the folder the chat works in. */
  folder: string
  access: AccessMode
  /** The chat's own worktree, in branch mode `worktree`; unset in mode `local` (see `workspace.ts`). */
  worktree?: ChatWorktree
}

/** What `setAccess` takes. */
export interface AccessRequest {
  chatId: string
  access: AccessMode
}

/** Why `value` is not an `AccessRequest`, or `undefined` when it is one. */
export function accessRequestProblem(value: unknown): string | undefined {
  const { chatId, access } = (typeof value === 'object' && value !== null ? value : {}) as Partial<
    Record<keyof AccessRequest, unknown>
  >
  if (!isChatId(chatId)) return 'the chat id is invalid.'
  if (!isAccessMode(access)) return 'the access mode is unknown.'
  return undefined
}

const ACCESS_LABELS: Record<AccessMode, { label: string; icon: string }> = {
  supervised: { label: 'Ask before each action', icon: 'i-lucide-shield-check' },
  'auto-accept-edits': { label: 'Accept file edits', icon: 'i-lucide-file-pen' },
  'full-access': { label: 'Full access', icon: 'i-lucide-shield-alert' }
}

/** The access modes as the page's select lists them, safest first. */
export const accessItems = () =>
  ACCESS_MODES.map((value) => ({ value, ...ACCESS_LABELS[value] }))

/** The last part of `folder`'s path (POSIX or Windows), or the path itself for a root. */
export function folderName(folder: string): string {
  const name = folder.split(/[\\/]/).filter(Boolean).at(-1)
  return name && !/^[A-Za-z]:$/.test(name) ? name : folder
}
