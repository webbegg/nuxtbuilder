// The SDK session-store adapter: mirrors each agent session's transcript into the plugin's
// storage, so a chat resumes with the agent's own context after the app restarts.
// `SessionStore` is `@alpha` in the SDK, which is why the SDK is pinned to an exact version.
import type { SessionKey, SessionStore, SessionStoreEntry } from '@anthropic-ai/claude-agent-sdk'
import type { DesktopStorage } from '@nuxtbuilder/kit/main'

/** The storage key of the transcripts' index (`TranscriptIndex`). */
const INDEX_KEY = 'transcripts'

/** What the store knows of one session: where it ran, when it was last written, its subkeys. */
interface TranscriptInfo {
  projectKey: string
  /** Last write, in milliseconds since the epoch. */
  mtime: number
  /** The session's subagent transcripts (`SessionKey.subpath`), in order of first write. */
  subpaths: string[]
}

/** On-storage shape of the index, by session id. */
interface TranscriptIndex {
  version: 1
  sessions: Record<string, TranscriptInfo>
}

export interface SessionStoreOptions {
  /** The clock of the sessions' `mtime`; `Date.now` unless given. */
  now?: () => number
}

/**
 * A `SessionStore` over the plugin's (unencrypted) storage. Each transcript is one storage
 * value, `transcript:<session id>` (plus `:<subpath>` for a subagent's), and an index holds
 * each session's project key, last write and subpaths.
 *
 * Transcripts are keyed by session id only (the SDK's session ids are unique UUIDs): the project
 * key comes from the chat's working folder, which changes when a folder is linked to the chat,
 * and the chat must still resume. Calls run one at a time, so concurrent appends all land in
 * call order. An entry whose `uuid` is already stored is skipped (the SDK retries batches).
 */
export function createSessionStore(
  storage: DesktopStorage,
  { now = Date.now }: SessionStoreOptions = {}
): SessionStore & Required<Pick<SessionStore, 'listSessions' | 'listSubkeys' | 'delete'>> {
  let queue: Promise<unknown> = Promise.resolve()
  /** Runs `task` once every earlier call has settled. */
  const serialized = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  const readIndex = async (): Promise<TranscriptIndex> => {
    const stored = (await storage.get(INDEX_KEY)) as TranscriptIndex | undefined
    return stored?.version === 1 ? stored : { version: 1, sessions: {} }
  }

  const readEntries = async (key: SessionKey): Promise<SessionStoreEntry[] | undefined> =>
    (await storage.get(transcriptKey(key))) as SessionStoreEntry[] | undefined

  return {
    append: (key, entries) =>
      serialized(async () => {
        const stored = (await readEntries(key)) ?? []
        const seen = new Set(stored.map((entry) => entry.uuid).filter(Boolean))
        for (const entry of entries) {
          if (entry.uuid !== undefined && seen.has(entry.uuid)) continue
          if (entry.uuid !== undefined) seen.add(entry.uuid)
          stored.push(entry)
        }
        await storage.set(transcriptKey(key), stored)

        const index = await readIndex()
        const info = (index.sessions[key.sessionId] ??= {
          projectKey: key.projectKey,
          mtime: 0,
          subpaths: []
        })
        info.mtime = Math.floor(now())
        if (key.subpath !== undefined && !info.subpaths.includes(key.subpath)) {
          info.subpaths.push(key.subpath)
        }
        await storage.set(INDEX_KEY, index)
      }),

    load: (key) => serialized(async () => (await readEntries(key)) ?? null),

    listSessions: (projectKey) =>
      serialized(async () =>
        Object.entries((await readIndex()).sessions)
          .filter(([, info]) => info.projectKey === projectKey)
          .map(([sessionId, { mtime }]) => ({ sessionId, mtime }))
      ),

    listSubkeys: ({ sessionId }) =>
      serialized(async () => [...((await readIndex()).sessions[sessionId]?.subpaths ?? [])]),

    // A subagent's key deletes that transcript; a session's key deletes it all.
    delete: (key) =>
      serialized(async () => {
        const index = await readIndex()
        const info = index.sessions[key.sessionId]
        if (key.subpath !== undefined) {
          await storage.delete(transcriptKey(key))
          if (info) info.subpaths = info.subpaths.filter((subpath) => subpath !== key.subpath)
        } else {
          for (const subpath of info?.subpaths ?? []) {
            await storage.delete(transcriptKey({ ...key, subpath }))
          }
          await storage.delete(transcriptKey({ sessionId: key.sessionId, projectKey: '' }))
          delete index.sessions[key.sessionId]
        }
        await storage.set(INDEX_KEY, index)
      })
  }
}

/** The storage key of a transcript: its session id, and its subpath for a subagent's. */
const transcriptKey = ({ sessionId, subpath }: SessionKey): string =>
  subpath === undefined ? `transcript:${sessionId}` : `transcript:${sessionId}:${subpath}`
