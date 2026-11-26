// The chat history, in the main process: the chat index and each chat's transcript in the
// plugin's (unencrypted) storage, and the SDK's local copy in the data directory.
import { createHash } from 'node:crypto'
import { readdir, realpath, rm } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { DesktopStorage } from '@nuxtbuilder/kit/main'
import { DEFAULT_ACCESS_MODE, isAccessMode } from './access'
import { chatTitle, transcriptTurns, type ChatSummary, type SavedChat } from './history'
import type { ChatLink } from './linking'
import { chatFolder, claudeConfigFolder, userClaudeConfigFolder, worktreesFolder } from './paths'
import { createSessionStore } from './session-store'
import { storedSharedPages, withSharedNames, withSharedPage, type SharedPage } from './shared-pages'
import type { ChatWorktree } from './workspace'
import { WORKTREE_BRANCH } from './worktrees'

/** The storage key of the chat index (`ChatIndex`). */
const INDEX_KEY = 'chats'

/**
 * What the index keeps of one chat. Settings saved with a chat (such as a linked folder or an
 * access mode) are added here as optional fields, so older entries stay valid.
 */
export interface ChatRecord extends ChatSummary {
  /** The SDK sessions the chat ran in, oldest first: its next turn resumes the last one. */
  sessionIds: string[]
  /** The folder linked to the chat and its access mode; unset while the chat is unlinked. */
  link?: ChatLink
  /** The pages its turns shared (the assistant panel's), by name only; unset if none did. */
  shared?: SharedPage[]
}

/** The key a shared page keeps of its turn's prompt: 16 hex digits of its SHA-256. */
const promptKey = (prompt: string): string => createHash('sha256').update(prompt).digest('hex').slice(0, 16)

/** On-storage shape of the chat index. */
interface ChatIndex {
  version: 1
  chats: ChatRecord[]
}

export interface ChatHistoryOptions {
  storage: DesktopStorage
  /** The plugin's data directory, holding the chats' folders and the SDK's local copies. */
  dataDirectory: string
  /** The clock of the chats' timestamps; `Date.now` unless given. */
  now?: () => number
}

export type ChatHistory = ReturnType<typeof createChatHistory>

export function createChatHistory({ storage, dataDirectory, now = Date.now }: ChatHistoryOptions) {
  const sessionStore = createSessionStore(storage, { now })

  let queue: Promise<unknown> = Promise.resolve()
  /** Runs `task` once every earlier index change has settled. */
  const serialized = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  const readIndex = async (): Promise<ChatIndex> => {
    const stored = (await storage.get(INDEX_KEY)) as ChatIndex | undefined
    return stored?.version === 1 ? stored : { version: 1, chats: [] }
  }
  const find = async (chatId: string) => (await readIndex()).chats.find(({ id }) => id === chatId)
  /**
   * The links of chats not saved yet (a chat is saved once its first turn starts), by chat id:
   * the first turn saves the chat with its link.
   */
  const unsavedLinks = new Map<string, ChatLink>()
  const summary = ({ id, title, createdAt, updatedAt, link }: ChatRecord): ChatSummary => ({
    id,
    title,
    createdAt,
    updatedAt,
    // As saved: a warning before deleting the chat errs on the safe side.
    ...(pathOfWorktree(link) !== undefined && { worktree: true as const })
  })

  return {
    /** The adapter the SDK mirrors each session's transcript to, and resumes it from. */
    sessionStore,

    /** The saved chats, most recently active first. */
    async list(): Promise<ChatSummary[]> {
      const { chats } = await readIndex()
      return [...chats]
        .sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
        .map(summary)
    },

    /** The saved chat `chatId` with its turns, or `null` when it was never saved. */
    async open(chatId: string): Promise<SavedChat | null> {
      const index = await readIndex()
      const record = index.chats.find(({ id }) => id === chatId)
      if (!record) return null
      const sessionId = record.sessionIds.at(-1)
      const entries =
        sessionId === undefined ? null : await sessionStore.load({ projectKey: '', sessionId })
      const link = await storedLink(record, index, dataDirectory)
      return {
        chat: summary(record),
        turns: withSharedNames(transcriptTurns(entries ?? []), storedSharedPages(record.shared), sessionId, promptKey),
        ...(link && { link })
      }
    },

    /** The folder linked to `chatId` and its access mode, or `undefined` while it is unlinked. */
    async linkOf(chatId: string): Promise<ChatLink | undefined> {
      const index = await readIndex()
      const record = index.chats.find(({ id }) => id === chatId)
      return record ? storedLink(record, index, dataDirectory) : unsavedLinks.get(chatId)
    },

    /** Links `link.folder` to `chatId`, in `link.access`, replacing its link, if any. */
    link: (chatId: string, link: ChatLink) =>
      serialized(async () => {
        const index = await readIndex()
        const record = index.chats.find(({ id }) => id === chatId)
        if (!record) {
          unsavedLinks.set(chatId, { ...link })
          return
        }
        record.link = { folder: link.folder, access: link.access }
        if (link.worktree) record.link.worktree = { ...link.worktree }
        await storage.set(INDEX_KEY, index)
      }),

    /** The links of the chats not saved yet (never sent), by chat id. */
    unsavedLinks: (): Map<string, ChatLink> => new Map(unsavedLinks),

    /** The worktree folders the saved chats name, normalized (checked or not). */
    async savedWorktreePaths(): Promise<Set<string>> {
      const paths = (await readIndex()).chats.map((record) => pathOfWorktree(record.link))
      return new Set(paths.filter((path) => path !== undefined))
    },

    /** The SDK session the next turn of `chatId` resumes, if it has run one. */
    async sessionOf(chatId: string): Promise<string | undefined> {
      return (await find(chatId))?.sessionIds.at(-1)
    },

    /**
     * Saves that a turn of `chatId` started in SDK session `sessionId`, with the user's
     * `prompt`: a new chat is titled from it. `sharedName` is the page the turn shared, if any:
     * only its name is kept, never the page's text.
     */
    saveTurn: (chatId: string, sessionId: string, prompt: string, sharedName?: string) =>
      serialized(async () => {
        const index = await readIndex()
        const at = now()
        let record = index.chats.find(({ id }) => id === chatId)
        if (!record) {
          record = { id: chatId, title: chatTitle(prompt), createdAt: at, updatedAt: at, sessionIds: [] }
          const link = unsavedLinks.get(chatId)
          if (link) record.link = link
          index.chats.push(record)
        }
        record.updatedAt = at
        if (record.sessionIds.at(-1) !== sessionId) record.sessionIds.push(sessionId)
        if (sharedName !== undefined) {
          const page = { sessionId, key: promptKey(prompt), name: sharedName }
          record.shared = withSharedPage(storedSharedPages(record.shared), page)
        }
        await storage.set(INDEX_KEY, index)
        unsavedLinks.delete(chatId)
      }),

    /**
     * Deletes chat `chatId`: its transcripts in the storage, the SDK's local copies, its
     * folder, then its index entry. Does nothing for a chat that was never saved.
     */
    remove: (chatId: string) =>
      serialized(async () => {
        unsavedLinks.delete(chatId)
        const index = await readIndex()
        const record = index.chats.find(({ id }) => id === chatId)
        for (const sessionId of record?.sessionIds ?? []) {
          await sessionStore.delete({ projectKey: '', sessionId })
          // A chat runs on the user's API key or, without one, on their Claude Code login:
          // its local copy is in the plugin's config folder or in Claude Code's own.
          await removeLocalCopy(claudeConfigFolder(dataDirectory), sessionId)
          await removeLocalCopy(userClaudeConfigFolder(), sessionId)
        }
        await rm(chatFolder(dataDirectory, chatId), { recursive: true, force: true })
        if (!record) return
        index.chats = index.chats.filter(({ id }) => id !== chatId)
        await storage.set(INDEX_KEY, index)
      })
  }
}

/**
 * The link of `record` read back from the (unencrypted, editable) storage: none unless its
 * folder is an absolute path; an unknown access mode reads as the safest one, and a worktree
 * reads as none unless the plugin could have created it for this chat (`storedWorktree`).
 */
async function storedLink(
  record: ChatRecord,
  index: ChatIndex,
  dataDirectory: string
): Promise<ChatLink | undefined> {
  const value: unknown = record.link
  if (typeof value !== 'object' || value === null) return undefined
  const { folder, access, worktree } = value as Record<string, unknown>
  if (typeof folder !== 'string' || !isAbsolute(folder)) return undefined
  const link: ChatLink = { folder, access: isAccessMode(access) ? access : DEFAULT_ACCESS_MODE }
  const stored = await storedWorktree(worktree, dataDirectory)
  // Two chats never share a worktree: deleting one would discard the other's changes.
  const shared = index.chats.some(
    (other) => other !== record && stored && pathOfWorktree(other.link) === stored.path
  )
  if (stored && !shared) link.worktree = stored
  return link
}

/**
 * The worktree path a saved link names, if any, normalized (`.`, `..` and a trailing `/`
 * resolved) so two spellings of one folder compare equal.
 */
function pathOfWorktree(link: unknown): string | undefined {
  const worktree = (link as { worktree?: unknown } | undefined)?.worktree
  const path = (worktree as { path?: unknown } | undefined)?.path
  return typeof path === 'string' && isAbsolute(path) ? resolve(path) : undefined
}

/**
 * A chat's worktree read back from the storage: only one with a branch the plugin names, in
 * the very folder the plugin creates for that branch, `<worktrees>/<repository>/<branch>` (the
 * branch's `/` written `-`), and working in that folder. Links are resolved, so none leads out
 * of the plugin's worktrees folder. Deleting the chat removes that folder.
 */
async function storedWorktree(value: unknown, dataDirectory: string): Promise<ChatWorktree | undefined> {
  if (typeof value !== 'object' || value === null) return undefined
  const { branch, base, commit, path, cwd } = value as Record<string, unknown>
  if (typeof branch !== 'string' || !WORKTREE_BRANCH.test(branch)) return undefined
  if (typeof commit !== 'string' || !/^[0-9a-f]{40,64}$/.test(commit)) return undefined
  if (typeof base !== 'string' || typeof path !== 'string' || typeof cwd !== 'string') return undefined
  const root = worktreesFolder(dataDirectory)
  if (!isAbsolute(path) || !isInside(root, path)) return undefined
  const parts = relative(root, path).split(sep)
  if (parts.length !== 2 || parts[0] === '.' || parts[1] !== branch.replace('/', '-')) return undefined
  if (cwd !== path && !isInside(path, cwd)) return undefined
  const real = await resolvedPath(path)
  if (real !== join(await resolvedPath(root), ...parts)) return undefined
  const realCwd = await resolvedPath(cwd)
  if (realCwd !== real && !isInside(real, realCwd)) return undefined
  return { branch, base, commit, path: resolve(path), cwd: resolve(cwd) }
}

/**
 * `path` with its links resolved: those of the part that exists, the rest as written (a
 * worktree's folder may be gone).
 */
async function resolvedPath(path: string): Promise<string> {
  try {
    return await realpath(path)
  } catch (error) {
    const parent = dirname(path)
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || parent === path) return path
    return join(await resolvedPath(parent), basename(path))
  }
}

/** Whether `path` is a folder below `folder` (not `folder` itself). */
function isInside(folder: string, path: string): boolean {
  const part = relative(folder, path)
  return part !== '' && !isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`)
}

/**
 * Removes the SDK's local copy of session `sessionId` from `configDirectory`: its transcript,
 * `projects/<project>/<session id>.jsonl`, and the folder of its subagents' transcripts,
 * `projects/<project>/<session id>/`, in whichever project folder they are (never through a
 * link).
 */
async function removeLocalCopy(configDirectory: string, sessionId: string): Promise<void> {
  // The SDK's session ids are UUIDs: anything else names no file of ours.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)) return
  const projects = join(configDirectory, 'projects')
  let entries: Dirent[]
  try {
    entries = await readdir(projects, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  // Only real folders: Claude Code makes its project folders itself, so a link leads to
  // somewhere else, which a delete never reaches into.
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    await rm(join(projects, entry.name, `${sessionId}.jsonl`), { force: true })
    await rm(join(projects, entry.name, sessionId), { recursive: true, force: true })
  }
}
