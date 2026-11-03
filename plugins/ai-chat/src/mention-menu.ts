// The @ menu of a linked chat's prompt: it follows the "@query" word at the caret, lists what
// the search answers for it and handles the menu's keys. Free of Vue: the page hands it a
// reactive `state` and applies the prompt edits it answers. Ported from cclient's
// `useMentions.js`.
import { findMention, insertMention, type Mention, type MentionEntry, type PromptEdit } from './mentions'

/** What the menu shows; the page renders it. */
export interface MentionMenuState {
  /** The "@query" word at the caret, or `null` while there is none. */
  mention: Mention | null
  /** The entries listed; the menu is open while there is any. */
  entries: MentionEntry[]
  /** The index of the highlighted entry. */
  active: number
}

/** What a key did: whether the menu used it, and the prompt edit it makes, if any. */
export interface MentionKeyResult {
  handled: boolean
  edit?: PromptEdit
}

export interface MentionMenuOptions {
  /** Whether the chat offers mentions (only a linked chat does). */
  enabled: () => boolean
  /** How long typing pauses before the search runs, in milliseconds; 80 unless given. */
  delay?: number
}

export function createMentionMenu(
  search: (query: string) => Promise<MentionEntry[]>,
  state: MentionMenuState,
  { enabled, delay = 80 }: MentionMenuOptions
) {
  // Each search is numbered: the answer of one that is no longer the latest is dropped.
  let request = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const close = (): void => {
    clearTimeout(timer)
    request++
    state.mention = null
    state.entries = []
    state.active = 0
  }

  /** Follows the text and the caret: call it after each input, click and caret move. */
  const update = (text: string, caret: number): void => {
    const found = enabled() ? findMention(text, caret) : null
    if (!found) return close()
    if (found.start === state.mention?.start && found.query === state.mention.query) return
    state.mention = found
    clearTimeout(timer)
    const id = ++request
    timer = setTimeout(async () => {
      const entries = await search(found.query).catch(() => [])
      if (id !== request) return
      state.entries = entries
      state.active = 0
    }, delay)
  }

  /** Puts `entry` in place of the "@query" word that ends at `caret`, and closes. */
  const choose = (entry: MentionEntry, text: string, caret: number): PromptEdit | undefined => {
    const mention = state.mention
    close()
    return mention ? insertMention(text, mention, caret, entry) : undefined
  }

  /**
   * Handles a key pressed in the prompt: the arrows move the highlight, Enter and Tab insert
   * the highlighted entry, Esc closes. Any other key, and every key while the menu is closed,
   * stays with the prompt.
   */
  const keydown = (key: string, text: string, caret: number): MentionKeyResult => {
    const count = state.entries.length
    if (!state.mention || count === 0) {
      if (state.mention && key === 'Escape') close()
      return { handled: false }
    }
    if (key === 'ArrowDown') state.active = (state.active + 1) % count
    else if (key === 'ArrowUp') state.active = (state.active - 1 + count) % count
    else if (key === 'Enter' || key === 'Tab') {
      return { handled: true, edit: choose(state.entries[state.active]!, text, caret) }
    } else if (key === 'Escape') close()
    else return { handled: false }
    return { handled: true }
  }

  return { update, choose, keydown, close }
}
