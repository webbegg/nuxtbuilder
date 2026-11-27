// The chat page's conversation: the turns sent so far, the events the main module pushed
// for them, and the `{ id, role, parts }` messages and status Nuxt UI's chat components show.
// Pure: no Vue, Nuxt or Electron imports. Pass a reactive array as `turns` to let the page
// react to its changes.
import type { ChatStatus, UIMessage } from 'ai'
import type { ChatEvent, StreamedItem, ToolItem, TurnStatus } from './events'
import type { ApprovalRequestEvent, QuestionRequestEvent } from './approval'
import type { FilesChangedEvent } from './changes'
import { buildTimeline, type TimelineRow } from './timeline'
import { actionOfPrompt, type A2uiAction, type Surface } from './a2ui'
import type { Card } from './card'

/** One turn: the user's message and what the reply holds so far. */
export interface Turn {
  id: string
  prompt: string
  /** The images sent with the prompt, as base64 data URLs. */
  images?: string[]
  /** The name of the page the message shared (the assistant panel's), if it shared one. */
  shared?: string
  /** `running` until the turn ends, then how it ended. */
  status: 'running' | TurnStatus
  items: TurnItem[]
  /** When the turn started and ended (`turn-start`, `turn-end`); unknown for a reopened chat. */
  startedAt?: number
  endedAt?: number
}

/** How a tool call went: still running, done, failed, denied by the user, or stopped. */
export type ToolStatus = 'running' | 'done' | 'error' | 'denied' | 'stopped'

/** A tool call of a linked chat's turn, with its output once it has ended. */
export type ToolCall = Omit<ToolItem, 'status'> & { status: ToolStatus; output: string }

/** The `data-tools` part: a run of consecutive tool calls and their summary. */
export interface ToolsData {
  summary: string
  tools: ToolCall[]
}

/** The `data-fold` part: the work before the final answer, under its "Worked for …" label. */
export interface FoldData {
  label: string
  parts: UIMessage['parts']
}

/** The `data-card` part: a card Claude showed (ADR 0011). */
export interface CardData {
  card: Card
}

/** The `data-surface` part: an A2UI surface Claude showed (ADR 0012), by its tool call's `id`. */
export interface SurfaceData {
  id: string
  surface: Surface
}

/** The `data-action` part: the A2UI action a button sent, as the user's message (ADR 0012). */
export interface ActionData {
  action: A2uiAction
}

/** A pending approval of a linked chat's turn: the action Claude asks to take. */
export type ApprovalData = Omit<ApprovalRequestEvent, 'type'>

/** A pending question of a linked chat's turn. */
export type QuestionData = Omit<QuestionRequestEvent, 'type'>

/** The files a linked chat's turn changed, with the snapshots their diffs compare. */
export type ChangesData = Omit<FilesChangedEvent, 'type'>

/**
 * A part of the reply: streamed text or thinking, a tool call, an error, an approval or
 * question waiting for the user (shown until it is settled), or the files the turn changed.
 */
export type TurnItem =
  | (StreamedItem & { streaming: boolean })
  | ToolCall
  | { kind: 'error'; id: string; text: string }
  | { kind: 'approval'; id: string; data: ApprovalData }
  | { kind: 'question'; id: string; data: QuestionData }
  | { kind: 'changes'; id: string; data: ChangesData }

/** Whether `item` waits for the user. */
const isPending = (item: TurnItem): item is Extract<TurnItem, { kind: 'approval' | 'question' }> =>
  item.kind === 'approval' || item.kind === 'question'

export interface Conversation {
  /**
   * Starts a turn with the user's `prompt` and attached `images`, sent `at` (now by default)
   * and sharing the page named `shared`, if any; its events are then `apply`'d to it.
   */
  send(prompt: string, images?: string[], at?: number, shared?: string): void
  /** Applies one event of the latest turn. */
  apply(event: ChatEvent): void
  /** The messages to show: per turn, the user's message, then the reply once it has parts. */
  messages(): UIMessage[]
  /**
   * The prompt's status: `submitted` until the reply's first part, `streaming` until the
   * turn ends, then `ready`.
   */
  status(): ChatStatus
  /** How the latest turn ended, `running`, or `undefined` before the first one. */
  lastTurnStatus(): Turn['status'] | undefined
  /**
   * When the running turn started (when it was sent, until the main module says), or
   * `undefined` when no turn is running.
   */
  runningSince(): number | undefined
}

export function createConversation(turns: Turn[] = []): Conversation {
  const latest = (): Turn | undefined => turns.at(-1)
  const toolCall = (turn: Turn, id: string) =>
    turn.items.find((item): item is ToolCall => item.id === id && item.kind === 'tool')
  const streamed = (turn: Turn, id: string) =>
    turn.items.find((item): item is Extract<TurnItem, { streaming: boolean }> =>
      item.id === id && 'streaming' in item
    )

  function apply(event: ChatEvent): void {
    const turn = latest()
    if (!turn || turn.status !== 'running') return
    switch (event.type) {
      case 'turn-start':
        turn.startedAt = event.at
        break
      case 'item-start':
        turn.items.push({ ...event.item, streaming: true })
        break
      case 'item-delta': {
        const item = streamed(turn, event.id)
        if (item) item.text += event.text
        break
      }
      case 'item-end': {
        const item = streamed(turn, event.id)
        if (item) item.streaming = false
        break
      }
      case 'tool-start':
        if (!turn.items.some((item) => item.id === event.item.id)) {
          turn.items.push({ ...event.item, output: '' })
        }
        break
      case 'tool-end': {
        const tool = toolCall(turn, event.id)
        if (!tool) break
        tool.output = event.output
        if (tool.status !== 'denied') tool.status = event.status
        break
      }
      case 'error':
        turn.items.push({ kind: 'error', id: `error-${turn.items.length}`, text: event.text })
        break
      case 'approval-request':
      case 'question-request': {
        const { type, ...data } = event
        const id = `${type}-${data.requestId}`
        turn.items.push(
          type === 'approval-request'
            ? { kind: 'approval', id, data: data as ApprovalData }
            : { kind: 'question', id, data: data as QuestionData }
        )
        break
      }
      case 'files-changed': {
        const { type, ...data } = event
        turn.items.push({ kind: 'changes', id: `${type}-${turn.items.length}`, data })
        break
      }
      case 'approval-resolved': {
        const settled = turn.items.find(
          (item) => isPending(item) && item.data.requestId === event.requestId
        )
        removeItems(turn, (item) => item === settled)
        // The tool the user denied (or whose question they dismissed) shows as denied.
        const tool = settled && isPending(settled) ? toolCall(turn, settled.data.toolUseId) : undefined
        if (tool && !event.allow) tool.status = 'denied'
        break
      }
      case 'turn-end':
        turn.status = event.status
        turn.endedAt = event.at
        // Nothing is waiting once the turn has ended.
        removeItems(turn, isPending)
        for (const item of turn.items) {
          if ('streaming' in item) item.streaming = false
          if (item.kind === 'tool' && item.status === 'running') item.status = 'stopped'
        }
        break
    }
  }

  const toPart = (item: Exclude<TurnItem, ToolCall>): UIMessage['parts'][number] => {
    if (item.kind === 'error') return { type: 'data-error', data: item.text }
    if (item.kind === 'approval') return { type: 'data-approval', data: item.data }
    if (item.kind === 'question') return { type: 'data-question', data: item.data }
    if (item.kind === 'changes') return { type: 'data-changes', data: item.data }
    return {
      type: item.kind === 'thinking' ? 'reasoning' : 'text',
      text: item.text,
      state: item.streaming ? 'streaming' : 'done'
    }
  }

  const rowParts = (rows: TimelineRow[]): UIMessage['parts'] =>
    rows.map((row) => {
      if (row.type === 'tools') {
        return { type: 'data-tools', data: { summary: row.summary, tools: row.tools } satisfies ToolsData }
      }
      if (row.type === 'card') return { type: 'data-card', data: { card: row.card } satisfies CardData }
      if (row.type === 'surface') {
        return { type: 'data-surface', data: { id: row.id, surface: row.surface } satisfies SurfaceData }
      }
      return toPart(row.item)
    })

  /** The reply's parts: the folded work, its cards, the final answer, then what came after it. */
  function replyParts(turn: Turn): UIMessage['parts'] {
    const { fold, cards, final, rows } = buildTimeline(turn)
    return [
      ...(fold
        ? [{ type: 'data-fold' as const, data: { label: fold.label, parts: rowParts(fold.rows) } satisfies FoldData }]
        : []),
      ...rowParts(cards),
      ...(final ? [toPart(final)] : []),
      ...rowParts(rows)
    ]
  }

  /**
   * The user's message: the images as files, the text, unless blank, then the shared page. A
   * message a button sent shows its text, then the action it carries.
   */
  const userParts = ({ prompt, images = [], shared }: Turn): UIMessage['parts'] => {
    const sent = actionOfPrompt(prompt)
    return [
      ...images.map((url) => ({ type: 'file' as const, mediaType: mediaTypeOf(url), url })),
      ...(images.length > 0 && prompt.trim() === '' ? [] : [{ type: 'text' as const, text: sent?.text ?? prompt }]),
      ...(sent ? [{ type: 'data-action' as const, data: { action: sent.action } satisfies ActionData }] : []),
      ...(shared === undefined ? [] : [{ type: 'data-shared' as const, data: shared }])
    ]
  }

  return {
    send(prompt, images = [], at = Date.now(), shared) {
      turns.push({
        id: `turn-${turns.length + 1}`,
        prompt,
        images,
        ...(shared !== undefined && { shared }),
        status: 'running',
        items: [],
        startedAt: at
      })
    },
    apply,
    messages: () =>
      turns.flatMap((turn): UIMessage[] => [
        { id: `${turn.id}-user`, role: 'user', parts: userParts(turn) },
        ...(turn.items.length === 0
          ? []
          : [
              {
                id: `${turn.id}-assistant`,
                role: 'assistant' as const,
                parts: replyParts(turn)
              }
            ])
      ]),
    status() {
      const turn = latest()
      if (!turn || turn.status !== 'running') return 'ready'
      return turn.items.length === 0 ? 'submitted' : 'streaming'
    },
    lastTurnStatus: () => latest()?.status,
    runningSince() {
      const turn = latest()
      return turn?.status === 'running' ? turn.startedAt : undefined
    }
  }
}

/** Removes the items of `turn` that `matches` selects, in place (the array may be reactive). */
function removeItems(turn: Turn, matches: (item: TurnItem) => boolean): void {
  for (let index = turn.items.length - 1; index >= 0; index--) {
    if (matches(turn.items[index]!)) turn.items.splice(index, 1)
  }
}

/** The media type of a data URL: `data:<type>;base64,…`. */
const mediaTypeOf = (dataUrl: string): string => /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? 'image/png'
