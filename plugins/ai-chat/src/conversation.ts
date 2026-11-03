// The chat page's conversation: the turns sent so far, the events the main module pushed
// for them, and the `{ id, role, parts }` messages and status Nuxt UI's chat components show.
// Pure: no Vue, Nuxt or Electron imports. Pass a reactive array as `turns` to let the page
// react to its changes.
import type { ChatStatus, UIMessage } from 'ai'
import type { ChatEvent, StreamedItem, TurnStatus } from './events'

/** One turn: the user's message and what the reply holds so far. */
export interface Turn {
  id: string
  prompt: string
  /** `running` until the turn ends, then how it ended. */
  status: 'running' | TurnStatus
  items: TurnItem[]
}

/** A part of the reply: streamed text or thinking, or an error. */
export type TurnItem =
  | (StreamedItem & { streaming: boolean })
  | { kind: 'error'; id: string; text: string }

export interface Conversation {
  /** Starts a turn with the user's `prompt`; its events are then `apply`'d to it. */
  send(prompt: string): void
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
}

export function createConversation(turns: Turn[] = []): Conversation {
  const latest = (): Turn | undefined => turns.at(-1)
  const streamed = (turn: Turn, id: string) =>
    turn.items.find((item): item is Extract<TurnItem, { streaming: boolean }> =>
      item.id === id && 'streaming' in item
    )

  function apply(event: ChatEvent): void {
    const turn = latest()
    if (!turn || turn.status !== 'running') return
    switch (event.type) {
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
      case 'error':
        turn.items.push({ kind: 'error', id: `error-${turn.items.length}`, text: event.text })
        break
      case 'turn-end':
        turn.status = event.status
        for (const item of turn.items) if ('streaming' in item) item.streaming = false
        break
    }
  }

  const toPart = (item: TurnItem): UIMessage['parts'][number] => {
    if (item.kind === 'error') return { type: 'data-error', data: item.text }
    return {
      type: item.kind === 'thinking' ? 'reasoning' : 'text',
      text: item.text,
      state: item.streaming ? 'streaming' : 'done'
    }
  }

  return {
    send(prompt) {
      turns.push({ id: `turn-${turns.length + 1}`, prompt, status: 'running', items: [] })
    },
    apply,
    messages: () =>
      turns.flatMap((turn): UIMessage[] => [
        { id: `${turn.id}-user`, role: 'user', parts: [{ type: 'text', text: turn.prompt }] },
        ...(turn.items.length === 0
          ? []
          : [
              {
                id: `${turn.id}-assistant`,
                role: 'assistant' as const,
                parts: turn.items.map(toPart)
              }
            ])
      ]),
    status() {
      const turn = latest()
      if (!turn || turn.status !== 'running') return 'ready'
      return turn.items.length === 0 ? 'submitted' : 'streaming'
    },
    lastTurnStatus: () => latest()?.status
  }
}
