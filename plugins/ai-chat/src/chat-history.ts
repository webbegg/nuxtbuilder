// The chat history, in the main process: the chat index and each chat's transcript in the
// plugin's (unencrypted) storage, and the SDK's local copy in the data directory.
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { DesktopStorage } from '@nuxtbuilder/kit/main'
import { chatTitle, transcriptTurns, type ChatSummary, type SavedChat } from './history'
import { chatFolder, claudeConfigFolder } from './paths'
import { createSessionStore } from './session-store'

/** The storage key of the chat index (`ChatIndex`). */
const INDEX_KEY = 'chats'

/**
 * What the index keeps of one chat. Settings saved with a chat (such as a linked folder or an
 * access mode) are added here as optional fields, so older entries stay valid.
 */
export interface ChatRecord extends ChatSummary {
  /** The SDK sessions the chat ran in, oldest first: its next turn resumes the last one. */
  sessionIds: string[]
}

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
  const summary = ({ id, title, createdAt, updatedAt }: ChatRecord): ChatSummary => ({
    id,
    title,
    createdAt,
    updatedAt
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
      const record = await find(chatId)
      if (!record) return null
      const sessionId = record.sessionIds.at(-1)
      const entries =
        sessionId === undefined ? null : await sessionStore.load({ projectKey: '', sessionId })
      return { chat: summary(record), turns: transcriptTurns(entries ?? []) }
    },

    /** The SDK session the next turn of `chatId` resumes, if it has run one. */
    async sessionOf(chatId: string): Promise<string | undefined> {
      return (await find(chatId))?.sessionIds.at(-1)
    },

    /**
     * Saves that a turn of `chatId` started in SDK session `sessionId`, with the user's
     * `prompt`: a new chat is titled from it.
     */
    saveTurn: (chatId: string, sessionId: string, prompt: string) =>
      serialized(async () => {
        const index = await readIndex()
        const at = now()
        let record = index.chats.find(({ id }) => id === chatId)
        if (!record) {
          record = { id: chatId, title: chatTitle(prompt), createdAt: at, updatedAt: at, sessionIds: [] }
          index.chats.push(record)
        }
        record.updatedAt = at
        if (record.sessionIds.at(-1) !== sessionId) record.sessionIds.push(sessionId)
        await storage.set(INDEX_KEY, index)
      }),

    /**
     * Deletes chat `chatId`: its transcripts in the storage, the SDK's local copies, its
     * folder, then its index entry. Does nothing for a chat that was never saved.
     */
    remove: (chatId: string) =>
      serialized(async () => {
        const index = await readIndex()
        const record = index.chats.find(({ id }) => id === chatId)
        for (const sessionId of record?.sessionIds ?? []) {
          await sessionStore.delete({ projectKey: '', sessionId })
          await removeLocalCopy(claudeConfigFolder(dataDirectory), sessionId)
        }
        await rm(chatFolder(dataDirectory, chatId), { recursive: true, force: true })
        if (!record) return
        index.chats = index.chats.filter(({ id }) => id !== chatId)
        await storage.set(INDEX_KEY, index)
      })
  }
}

/**
 * Removes the SDK's local copy of session `sessionId` from `configDirectory`: its transcript,
 * `projects/<project>/<session id>.jsonl`, and the folder of its subagents' transcripts,
 * `projects/<project>/<session id>/`, in whichever project folder they are.
 */
async function removeLocalCopy(configDirectory: string, sessionId: string): Promise<void> {
  // The SDK's session ids are UUIDs: anything else names no file of ours.
  if (!/^[A-Za-z0-9-]{1,64}$/.test(sessionId)) return
  const projects = join(configDirectory, 'projects')
  let folders: string[]
  try {
    folders = await readdir(projects)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  for (const folder of folders) {
    await rm(join(projects, folder, `${sessionId}.jsonl`), { force: true })
    await rm(join(projects, folder, sessionId), { recursive: true, force: true })
  }
}
