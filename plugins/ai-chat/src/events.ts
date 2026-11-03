// Translates Claude Agent SDK messages into the small event contract the chat page consumes.
// Subagent traffic (`parent_tool_use_id` set) is skipped: only the main conversation is shown.
// Ported from cclient's `src/main/claudeEvents.js`. Pure: no Node, Nuxt or Electron imports.
import type { ApprovalEvent } from './approval'
import type { FilesChangedEvent } from './changes'

/** Tool output longer than this is cut, so one tool cannot flood the page. */
export const MAX_OUTPUT_CHARS = 20_000

/** How a turn ended. */
export type TurnStatus = 'completed' | 'stopped' | 'error'

/** A streamed block of the reply: its text grows through `item-delta` events. */
export interface StreamedItem {
  id: string
  kind: 'text' | 'thinking'
  text: string
}

/** A tool call Claude made. */
export interface ToolItem {
  id: string
  kind: 'tool'
  name: string
  input: unknown
  status: 'running'
}

/** One event of a chat's turn, in the order the page applies them. */
export type ChatEvent =
  | { type: 'turn-start'; at: number }
  | { type: 'item-start'; item: StreamedItem }
  | { type: 'item-delta'; id: string; text: string }
  | { type: 'item-end'; id: string }
  | { type: 'tool-start'; item: ToolItem }
  | { type: 'tool-end'; id: string; status: 'done' | 'error'; output: string }
  | { type: 'error'; text: string }
  | { type: 'turn-end'; at: number; status: TurnStatus }
  // A linked chat's approvals and questions (`approval.ts`).
  | ApprovalEvent
  // The files a turn of a linked chat changed (`changes.ts`).
  | FilesChangedEvent

/**
 * The parts of an SDK message (`SDKMessage`) the translator reads. Declared structurally so
 * the translator and its tests don't depend on the SDK's full message types.
 */
export interface AgentMessage {
  type: string
  subtype?: string
  parent_tool_use_id?: string | null
  event?: unknown
  message?: unknown
  is_error?: boolean
  result?: string
  errors?: string[]
}

interface ContentBlock {
  type: string
  id?: string
  name?: string
  input?: unknown
  text?: string
  tool_use_id?: string
  is_error?: boolean
  content?: unknown
}

interface StreamEvent {
  type: string
  index?: number
  message?: { id: string }
  content_block?: { type: string }
  delta?: { type: string; text?: string; thinking?: string }
}

const STREAMED_BLOCK_KINDS: Record<string, StreamedItem['kind'] | undefined> = {
  text: 'text',
  thinking: 'thinking'
}

type Delta = NonNullable<StreamEvent['delta']>

const DELTA_TEXT: Record<string, ((delta: Delta) => string) | undefined> = {
  text_delta: (delta) => delta.text ?? '',
  thinking_delta: (delta) => delta.thinking ?? ''
}

function flattenToolOutput(content: unknown): string {
  const text = Array.isArray(content)
    ? (content as ContentBlock[])
        .map((part) => (part.type === 'text' ? (part.text ?? '') : `[${part.type}]`))
        .join('\n')
    : String(content ?? '')
  return text.length > MAX_OUTPUT_CHARS
    ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n… (truncated)`
    : text
}

const contentOf = (message: AgentMessage): unknown =>
  (message.message as { content?: unknown } | undefined)?.content

/**
 * A translator for one turn: call it with each SDK message, in order, and apply the events
 * it returns. It keeps the state streaming needs (the current message and its open blocks).
 */
export function createTranslator(): (message: AgentMessage) => ChatEvent[] {
  let messageId = ''
  const streamedBlocks = new Set<string>()

  function translateStreamEvent(event: StreamEvent): ChatEvent[] {
    const id = `${messageId}:${event.index}`
    switch (event.type) {
      case 'message_start':
        messageId = event.message?.id ?? ''
        streamedBlocks.clear()
        return []
      case 'content_block_start': {
        const kind = STREAMED_BLOCK_KINDS[event.content_block?.type ?? '']
        if (!kind) return []
        streamedBlocks.add(id)
        return [{ type: 'item-start', item: { id, kind, text: '' } }]
      }
      case 'content_block_delta': {
        const read = event.delta && DELTA_TEXT[event.delta.type]
        return read && event.delta && streamedBlocks.has(id)
          ? [{ type: 'item-delta', id, text: read(event.delta) }]
          : []
      }
      case 'content_block_stop':
        return streamedBlocks.delete(id) ? [{ type: 'item-end', id }] : []
      default:
        return []
    }
  }

  return function translate(message) {
    if (message.parent_tool_use_id) return []
    switch (message.type) {
      case 'stream_event':
        return translateStreamEvent(message.event as StreamEvent)
      case 'assistant': {
        const content = contentOf(message)
        if (!Array.isArray(content)) return []
        return (content as ContentBlock[])
          .filter((block) => block.type === 'tool_use')
          .map((block) => ({
            type: 'tool-start',
            item: {
              id: block.id ?? '',
              kind: 'tool',
              name: block.name ?? '',
              input: block.input,
              status: 'running'
            }
          }))
      }
      case 'user': {
        const content = contentOf(message)
        if (!Array.isArray(content)) return []
        return (content as ContentBlock[])
          .filter((block) => block.type === 'tool_result')
          .map((block) => ({
            type: 'tool-end',
            id: block.tool_use_id ?? '',
            status: block.is_error ? 'error' : 'done',
            output: flattenToolOutput(block.content)
          }))
      }
      case 'result':
        if (!message.is_error) return []
        return [
          {
            type: 'error',
            text:
              (message.subtype === 'success' ? message.result : message.errors?.join('\n')) ||
              message.subtype ||
              'The reply failed.'
          }
        ]
      default:
        return []
    }
  }
}
