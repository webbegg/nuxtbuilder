// The files a turn of a linked chat changed: the event that lists them, the channel that
// answers a file's diff and the check of what the page asks, shared by the main module and
// the chat page, so it stays free of Nuxt, Node and Electron imports.
import { isChatId } from './chat'

export const CHANGES_CHANNELS = {
  /**
   * Answers the unified diff (`DiffRequest`) between the two snapshots of one of a linked
   * chat's turns (those its `files-changed` event pushed while the app runs), of one file or
   * of the whole folder, cut at `MAX_DIFF_CHARS`; an empty text for an unlinked chat.
   */
  diff: 'plugin:ai-chat:diff'
} as const

/** A file a turn changed, relative to the linked folder. Binary files have `null` counts. */
export interface ChangedFile {
  path: string
  additions: number | null
  deletions: number | null
}

/**
 * Pushed before `turn-end` when a turn changed files of a linked folder that is a git
 * repository: the snapshots before (`from`) and after (`to`) the turn, and the files.
 */
export interface FilesChangedEvent {
  type: 'files-changed'
  from: string
  to: string
  files: ChangedFile[]
}

/** What `diff` takes: without `path`, the diff of the whole folder. */
export interface DiffRequest {
  chatId: string
  from: string
  to: string
  path?: string
}

/** The longest file path `diff` accepts, in characters. */
const MAX_PATH_LENGTH = 4096

/** Whether `value` is a git object id (SHA-1 or SHA-256), the only revisions a diff takes. */
export const isObjectId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(value)

/** Why `value` is not a `DiffRequest`, or `undefined` when it is. */
export function diffRequestProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return 'The request must be an object.'
  const { chatId, from, to, path } = value as Partial<Record<keyof DiffRequest, unknown>>
  if (!isChatId(chatId)) return 'The chat id is invalid.'
  if (!isObjectId(from) || !isObjectId(to)) return 'Invalid snapshot id.'
  if (path === undefined) return undefined
  if (typeof path !== 'string' || path === '' || path.length > MAX_PATH_LENGTH || path.includes('\0')) {
    return 'The file path is invalid.'
  }
  return undefined
}

/**
 * The snapshots (`from`, `to`) of each chat's turns that changed files, kept while the app
 * runs: a diff is read only between the two snapshots of one of the chat's own turns.
 */
export function createTurnSnapshots() {
  const turns = new Map<string, Set<string>>()
  const key = (from: string, to: string) => `${from}..${to}`
  return {
    /** Remembers that a turn of `chatId` went from snapshot `from` to `to`. */
    add(chatId: string, from: string, to: string): void {
      let pairs = turns.get(chatId)
      if (!pairs) turns.set(chatId, (pairs = new Set()))
      pairs.add(key(from, to))
    },
    /** Whether a turn of `chatId` went from snapshot `from` to `to`. */
    has: (chatId: string, from: string, to: string): boolean =>
      turns.get(chatId)?.has(key(from, to)) ?? false,
    /** Forgets the turns of `chatId`, as when it is deleted. */
    forget(chatId: string): void {
      turns.delete(chatId)
    }
  }
}
