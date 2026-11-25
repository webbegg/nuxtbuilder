// The chat history's channels and what travels on them, shared by the main module and the
// chat page, so it stays free of Nuxt, Node and Electron imports.
import type { ToolCall, Turn, TurnItem } from './conversation'
import { createTranslator } from './events'
import type { ChatLink } from './linking'
import { createTurnErrorExplainer } from './turn-errors'

export const HISTORY_CHANNELS = {
  /** Answers the saved chats (`ChatSummary[]`), most recently active first. */
  list: 'plugin:ai-chat:chats',
  /** Answers the saved chat whose id it is given (`SavedChat`), or `null` when there is none. */
  open: 'plugin:ai-chat:open-chat',
  /** Deletes the chat whose id it is given, stopping its running turn first. */
  delete: 'plugin:ai-chat:delete-chat'
} as const

/** A saved chat, as the list shows it. */
export interface ChatSummary {
  id: string
  /** From the chat's first message. */
  title: string
  /** When the chat's first turn started, in milliseconds since the epoch. */
  createdAt: number
  /** When the chat's latest turn started, in milliseconds since the epoch. */
  updatedAt: number
  /** Set when the chat works in a worktree of its own, which deleting the chat removes. */
  worktree?: true
}

/** What the page asks before deleting a chat, when deleting it loses work. */
export interface DeleteConfirmation {
  title: string
  description: string
}

/**
 * What the page asks before deleting `chat`, or `undefined` when it deletes it right away:
 * a chat in its own worktree takes the worktree, and its uncommitted changes, with it.
 */
export function deleteConfirmation(chat: ChatSummary): DeleteConfirmation | undefined {
  if (!chat.worktree) return undefined
  return {
    title: `Delete "${chat.title}"?`,
    description:
      'The chat works in a worktree of its own: deleting the chat removes it, and the uncommitted changes in its worktree are discarded. Its branch stays if something was committed to it.'
  }
}

/** What `createChatDeleter` needs from the page. */
export interface ChatDeleterDeps {
  /** The saved chat `id`, if it is still there. */
  find(id: string): ChatSummary | undefined
  /** Asks the user, resolving whether they confirmed: core's `useConfirm()`. */
  confirm(options: DeleteConfirmation & {
    confirmLabel: string
    cancelLabel: string
    color: 'error'
    icon: string
  }): Promise<boolean>
  /** Deletes chat `id`. */
  remove(id: string): Promise<void>
}

/**
 * Deletes a chat, asking first when deleting it loses work (`deleteConfirmation`). Pressing
 * delete again while it asks does nothing, and a chat that went away meanwhile is left alone.
 */
export function createChatDeleter({ find, confirm, remove }: ChatDeleterDeps): (id: string) => Promise<void> {
  const deleting = new Set<string>()
  return async (id) => {
    if (deleting.has(id)) return
    deleting.add(id)
    try {
      const chat = find(id)
      const confirmation = chat && deleteConfirmation(chat)
      const confirmed = !confirmation || await confirm({
        ...confirmation,
        confirmLabel: 'Delete the chat',
        cancelLabel: 'Keep the chat',
        color: 'error',
        icon: 'i-lucide-trash-2'
      })
      if (confirmed && find(id)) await remove(id)
    } finally {
      deleting.delete(id)
    }
  }
}

/**
 * What `open` answers: the chat and its turns, rebuilt from its saved transcript, and the
 * folder linked to it, if any.
 */
export interface SavedChat {
  chat: ChatSummary
  turns: Turn[]
  link?: ChatLink
}

/** The longest title, in characters. */
const MAX_TITLE_LENGTH = 60

/**
 * The title of a chat whose first message is `prompt`: its first line, spaces collapsed, cut
 * at `MAX_TITLE_LENGTH` characters. No model is asked for a title.
 */
export function chatTitle(prompt: string): string {
  const line = prompt.trim().split('\n', 1)[0]!.replace(/\s+/g, ' ').trim()
  if (line === '') return 'New chat'
  return line.length <= MAX_TITLE_LENGTH ? line : `${line.slice(0, MAX_TITLE_LENGTH - 1)}…`
}

/** One transcript line, as the SDK's session store sees it: opaque but for a few fields. */
interface TranscriptEntry {
  type?: unknown
  uuid?: unknown
  isMeta?: unknown
  isSidechain?: unknown
  /** Set on the made-up reply the agent saves for a refused API request. */
  isApiErrorMessage?: unknown
  /** The kind of that refusal (a bad key, a rate limit...). */
  error?: unknown
  message?: { content?: unknown }
}

/**
 * The turns of a saved transcript (the SDK's JSONL entries), for the chat page: each user
 * message (its text and images) starts a turn, and the text and thinking blocks and tool calls
 * (with their results) of the replies that follow are its items. A refused API request the
 * agent saved as a reply is the turn's error instead. Meta and subagent (sidechain) messages
 * and unreadable entries are skipped.
 */
export function transcriptTurns(entries: readonly unknown[]): Turn[] {
  const turns: Turn[] = []
  // Reads tool calls and results as the live chat does.
  const translate = createTranslator()
  for (const value of entries) {
    if (typeof value !== 'object' || value === null) continue
    const entry = value as TranscriptEntry
    if (entry.isMeta === true || entry.isSidechain === true) continue
    const content = typeof entry.message === 'object' ? entry.message?.content : undefined

    if (entry.type === 'user') {
      const turn = turns.at(-1)
      for (const event of translate({ type: 'user', message: { content } })) {
        if (event.type !== 'tool-end' || !turn) continue
        const tool = turn.items.find(
          (item): item is ToolCall => item.kind === 'tool' && item.id === event.id
        )
        if (tool) Object.assign(tool, { status: event.status, output: event.output })
      }
      const prompt = userText(content)
      const images = userImages(content)
      if (prompt !== undefined || images.length > 0) {
        turns.push({
          id: `turn-${turns.length + 1}`,
          prompt: prompt ?? '',
          ...(images.length > 0 && { images }),
          status: 'completed',
          items: []
        })
      }
    } else if (entry.type === 'assistant' && Array.isArray(content)) {
      const turn = turns.at(-1)
      if (!turn) continue
      if (entry.isApiErrorMessage === true) {
        turn.status = 'error'
        turn.items.push({ id: String(entry.uuid), kind: 'error', text: apiErrorText(entry, content) })
        continue
      }
      content.forEach((block: unknown, index) => {
        const item = replyItem(block, `${String(entry.uuid)}:${index}`)
        if (item) turn.items.push(item)
        for (const event of translate({ type: 'assistant', message: { content: [block] } })) {
          if (event.type === 'tool-start') {
            // A call the transcript holds no result of was cut short.
            turn.items.push({ ...event.item, status: 'stopped', output: '' })
          }
        }
      })
    }
  }
  return turns
}

/** Why a refused API request failed, said as the live chat says it (`turn-errors.ts`). */
function apiErrorText(entry: TranscriptEntry, content: unknown[]): string {
  const explainer = createTurnErrorExplainer()
  explainer.observe({ type: 'assistant', error: entry.error })
  const text = content.flatMap((block: unknown) => {
    const { type, text } = (block ?? {}) as { type?: unknown; text?: unknown }
    return type === 'text' && typeof text === 'string' ? [text] : []
  })
  return explainer.explain(text.join('\n') || 'The reply failed.')
}

/** The text of a user message, or `undefined` when it holds none (such as a tool result). */
function userText(content: unknown): string | undefined {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return undefined
  const texts = content.flatMap((block: unknown) => {
    const { type, text } = (block ?? {}) as { type?: unknown; text?: unknown }
    return type === 'text' && typeof text === 'string' ? [text] : []
  })
  return texts.length === 0 ? undefined : texts.join('\n')
}

/** The images of a user message, as base64 data URLs. */
function userImages(content: unknown): string[] {
  if (!Array.isArray(content)) return []
  return content.flatMap((block: unknown) => {
    const { type, source } = (block ?? {}) as { type?: unknown; source?: unknown }
    const { type: kind, media_type: mediaType, data } = (source ?? {}) as Record<string, unknown>
    return type === 'image' && kind === 'base64' && typeof mediaType === 'string' && typeof data === 'string'
      ? [`data:${mediaType};base64,${data}`]
      : []
  })
}

/** The item a reply's content block shows as: text or thinking, or `undefined`. */
function replyItem(block: unknown, id: string): TurnItem | undefined {
  const { type, text, thinking } = (block ?? {}) as Record<string, unknown>
  if (type === 'text' && typeof text === 'string') {
    return { id, kind: 'text', text, streaming: false }
  }
  if (type === 'thinking' && typeof thinking === 'string') {
    return { id, kind: 'thinking', text: thinking, streaming: false }
  }
  return undefined
}
