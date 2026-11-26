import { describe, expect, it, vi } from 'vitest'
import type { ChatPush } from './chat'
import { createChatHub, openingSteps } from './chat-hub'

/** A hub whose pushes the test sends through `push`. */
function hubWithPushes() {
  let listener: ((push: ChatPush) => void) | undefined
  const unsubscribe = vi.fn(() => void (listener = undefined))
  const subscribe = vi.fn((next: (push: ChatPush) => void) => {
    listener = next
    return unsubscribe
  })
  const hub = createChatHub({ subscribe })
  /** Streams `text` as one reply item of chat `chatId`. */
  const push = (chatId: string, text: string): void => {
    listener?.({ chatId, event: { type: 'item-start', item: { id: 'r1', kind: 'text', text: '' } } })
    listener?.({ chatId, event: { type: 'item-delta', id: 'r1', text } })
  }
  return { hub, subscribe, unsubscribe, push }
}

const replyOf = (hub: ReturnType<typeof createChatHub>, chatId: string): unknown =>
  hub.open(chatId).messages().at(-1)?.parts

describe('createChatHub', () => {
  // The chat page and the assistant panel show the same chats, streaming once.
  it('subscribes once for every view that uses it, and gives each push to its open chat', () => {
    const { hub, subscribe, push } = hubWithPushes()
    hub.retain()
    hub.retain()
    hub.open('chat-a').send('Hi', [])
    push('chat-a', 'Hello')
    push('chat-b', 'ignored, not open')

    expect(subscribe).toHaveBeenCalledOnce()
    expect(replyOf(hub, 'chat-a')).toEqual([expect.objectContaining({ type: 'text', text: 'Hello' })])
    expect(hub.isOpen('chat-b')).toBe(false)
  })

  it('keeps its chats while a view still uses it', () => {
    const { hub, unsubscribe } = hubWithPushes()
    const releasePage = hub.retain()
    hub.retain()
    hub.open('chat-a')
    releasePage()

    expect(unsubscribe).not.toHaveBeenCalled()
    expect(hub.isOpen('chat-a')).toBe(true)
  })

  // Pushes stop reaching a view once it is gone: chats kept then would miss events.
  it('unsubscribes and forgets its chats once the last view leaves, and starts afresh after', () => {
    const { hub, subscribe, unsubscribe } = hubWithPushes()
    const release = hub.retain()
    hub.open('chat-a')
    release()
    release()

    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(hub.isOpen('chat-a')).toBe(false)
    hub.retain()
    expect(subscribe).toHaveBeenCalledTimes(2)
  })

  it('counts nothing when subscribing throws, and tries again on the next view', () => {
    const subscribe = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('Channel not allowed on this page')
      })
      .mockImplementation(() => () => {})
    const hub = createChatHub({ subscribe })

    expect(() => hub.retain()).toThrow('Channel not allowed on this page')
    hub.retain()
    expect(subscribe).toHaveBeenCalledTimes(2)
  })

  it('works without the desktop app, with nothing to subscribe to', () => {
    const hub = createChatHub({ subscribe: () => undefined })
    expect(() => hub.retain()()).not.toThrow()
  })

  // A view showing a chat that closes (deleted on the page) must look again.
  it('tells when a chat closes, and when it forgets them all', () => {
    const changed = vi.fn()
    const hub = createChatHub({ subscribe: () => () => {}, changed })
    const release = hub.retain()
    hub.open('chat-a')
    hub.close('chat-a')
    expect(changed).toHaveBeenCalledOnce()
    release()
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('wraps the turns of each chat it opens', () => {
    const wrap = vi.fn((turns) => turns)
    const hub = createChatHub({ subscribe: () => undefined, wrap })
    hub.open('chat-a')
    expect(wrap).toHaveBeenCalledOnce()
  })
})

// The chat page keeps a chat's folder link itself, and the hub's chats outlive the page.
describe('openingSteps', () => {
  it('reads the saved chat for a chat not open, and takes its turns', () => {
    expect(openingSteps({ open: false, linkKnown: false })).toEqual({ readSaved: true, takeTurns: true })
  })

  it('reads the saved chat for its link only when the chat is open but this page has not read it', () => {
    expect(openingSteps({ open: true, linkKnown: false })).toEqual({ readSaved: true, takeTurns: false })
  })

  it('reads nothing for an open chat whose link is known', () => {
    expect(openingSteps({ open: true, linkKnown: true })).toEqual({ readSaved: false, takeTurns: false })
  })
})
