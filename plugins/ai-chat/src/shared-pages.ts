// The pages the assistant panel's messages shared, as a chat keeps them: the page's name only,
// never its text, with the turn it went with. Pure: the main module keys them by a hash of the
// turn's prompt, and names the turns of a reopened chat.
import type { Turn } from './conversation'
import { MAX_SHARED_NAME_LENGTH } from './view-context'

/** A page a turn shared: the session the turn ran in, its prompt's key, and the page's name. */
export interface SharedPage {
  sessionId: string
  key: string
  name: string
}

/**
 * `turns`, the transcript of session `sessionId`, with the turns that shared a page named
 * (`Turn.shared`): the session's shared pages, in order, each to the next turn whose prompt has
 * its key (`keyOf`). Turns are changed in place, and returned.
 */
export function withSharedNames(
  turns: Turn[],
  shared: readonly SharedPage[],
  sessionId: string | undefined,
  keyOf: (prompt: string) => string
): Turn[] {
  const pages = shared.filter((page) => page.sessionId === sessionId)
  let next = 0
  for (const turn of turns) {
    const page = pages[next]
    if (!page) break
    if (keyOf(turn.prompt) !== page.key) continue
    turn.shared = page.name
    next++
  }
  return turns
}

/**
 * A chat's shared pages read back from the (unencrypted, editable) storage: entries that are not
 * a `SharedPage` (a 16 hex digit key, a name of 1 to `MAX_SHARED_NAME_LENGTH` characters)
 * are dropped.
 */
export function storedSharedPages(value: unknown): SharedPage[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry: unknown) => {
    const { sessionId, key, name } = (entry ?? {}) as Record<string, unknown>
    if (typeof sessionId !== 'string' || typeof key !== 'string' || !/^[0-9a-f]{16}$/.test(key)) return []
    if (typeof name !== 'string' || name === '' || name.length > MAX_SHARED_NAME_LENGTH) return []
    return [{ sessionId, key, name }]
  })
}
