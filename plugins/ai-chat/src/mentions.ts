// @ mentions of a linked chat's files, shared by the main module and the chat page, so it stays
// free of Nuxt, Node and Electron imports. Typing @ in the prompt of a linked chat lists the
// files and folders of its folder (searched in the main module, `entries.ts`); files dropped
// from the folder become @ references too (`dropped.ts`). Ported from cclient's
// `chat/mentions.js`.

import { isChatId } from './chat'

export const MENTION_CHANNELS = {
  /**
   * Searches the files and folders of a linked chat's folder (`SearchEntriesRequest`); answers
   * the best matches, `MentionEntry[]`. Refused for an unlinked chat.
   */
  search: 'plugin:ai-chat:search-entries',
  /**
   * Describes the absolute paths of files dropped into a linked chat's prompt
   * (`DescribeDroppedRequest`); answers `DroppedEntries`: those in the folder as references,
   * the others refused. Refused for an unlinked chat.
   */
  describeDropped: 'plugin:ai-chat:describe-dropped'
} as const

/** The longest query `search` takes. */
export const MAX_QUERY_LENGTH = 256

/** The most paths `describeDropped` takes at once. */
export const MAX_DROPPED_PATHS = 100

/** What `search` takes. */
export interface SearchEntriesRequest {
  chatId: string
  /** What follows the @. */
  query: string
}

/** What `describeDropped` takes. */
export interface DescribeDroppedRequest {
  chatId: string
  /** The absolute paths of the dropped files and folders. */
  paths: string[]
}

/** What `describeDropped` answers. */
export interface DroppedEntries {
  /** The dropped paths in the folder, as references relative to it. */
  entries: MentionEntry[]
  /** The dropped paths outside the folder, as given. */
  refused: string[]
}

const fields = (request: unknown) => (request ?? {}) as Partial<Record<string, unknown>>

/** Why `request` is not a `SearchEntriesRequest`, or `undefined` when it is one. */
export function searchEntriesProblem(request: unknown): string | undefined {
  const { chatId, query } = fields(request)
  if (!isChatId(chatId)) return 'the chat id is invalid.'
  if (typeof query !== 'string' || query.length > MAX_QUERY_LENGTH) {
    return `the query must be text of at most ${MAX_QUERY_LENGTH} characters.`
  }
  return undefined
}

/** Why `request` is not a `DescribeDroppedRequest`, or `undefined` when it is one. */
export function describeDroppedProblem(request: unknown): string | undefined {
  const { chatId, paths } = fields(request)
  if (!isChatId(chatId)) return 'the chat id is invalid.'
  if (!Array.isArray(paths) || paths.length > MAX_DROPPED_PATHS) {
    return `the paths must be a list of at most ${MAX_DROPPED_PATHS} paths.`
  }
  return undefined
}

/** A file or folder of a linked chat's folder, as a path relative to it (`/`-separated). */
export interface MentionEntry {
  path: string
  kind: 'file' | 'directory'
}

/** The "@query" word being typed: where its @ is, and what follows it. */
export interface Mention {
  start: number
  query: string
}

/** A prompt edit: the new text and where the caret goes. */
export interface PromptEdit {
  text: string
  caret: number
}

/** The "@query" word ending at the caret, when it starts a word; `null` otherwise. */
export function findMention(text: string, caret: number): Mention | null {
  const match = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret))
  if (!match) return null
  return { start: match.index + match[1]!.length, query: match[2]! }
}

/** "@path " for an entry: folders end in "/", paths with spaces are quoted. */
function formatReference(entry: MentionEntry): string {
  const path = entry.kind === 'directory' ? `${entry.path}/` : entry.path
  return `@${/\s/.test(path) ? `"${path}"` : path} `
}

/** Replaces the "@query" of `mention`, which ends at `caret`, with "@path ". */
export function insertMention(
  text: string,
  mention: Mention,
  caret: number,
  entry: MentionEntry
): PromptEdit {
  const insertion = formatReference(entry)
  return {
    text: text.slice(0, mention.start) + insertion + text.slice(caret),
    caret: mention.start + insertion.length
  }
}

/** Inserts "@path " references for dropped entries at the caret, after a space when needed. */
export function insertReferences(text: string, caret: number, entries: MentionEntry[]): PromptEdit {
  const before = text.slice(0, caret)
  const separator = before && !/\s$/.test(before) ? ' ' : ''
  const insertion = separator + entries.map(formatReference).join('')
  return { text: before + insertion + text.slice(caret), caret: caret + insertion.length }
}
