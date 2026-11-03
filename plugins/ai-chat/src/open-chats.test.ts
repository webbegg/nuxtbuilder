import { describe, expect, it } from 'vitest'
import type { Turn } from './conversation'
import { createOpenChats } from './open-chats'

const delta = (chatId: string, text: string) => ({
  chatId,
  event: { type: 'item-delta' as const, id: 'm:0', text }
})
const start = (chatId: string) => ({
  chatId,
  event: { type: 'item-start' as const, item: { id: 'm:0', kind: 'text' as const, text: '' } }
})

const texts = (chats: ReturnType<typeof createOpenChats>, chatId: string) =>
  chats
    .open(chatId)
    .messages()
    .flatMap(({ parts }) => parts.map((part) => ('text' in part ? part.text : '')))

describe('open chats', () => {
  it("routes each chat's events to its own conversation", () => {
    const chats = createOpenChats()
    chats.open('chat-a').send('To A')
    chats.open('chat-b').send('To B')

    for (const push of [start('chat-a'), start('chat-b'), delta('chat-b', 'B'), delta('chat-a', 'A')]) {
      chats.apply(push)
    }

    expect(texts(chats, 'chat-a')).toEqual(['To A', 'A'])
    expect(texts(chats, 'chat-b')).toEqual(['To B', 'B'])
  })

  it('ignores the events of a chat that is not open', () => {
    const chats = createOpenChats()
    chats.apply(start('chat-x'))
    expect(chats.isOpen('chat-x')).toBe(false)
  })

  it('opens a chat with its saved turns', () => {
    const saved: Turn[] = [
      {
        id: 'turn-1',
        prompt: 'Hi',
        status: 'completed',
        items: [{ id: 'a:0', kind: 'text', text: 'Hello!', streaming: false }]
      }
    ]
    const chats = createOpenChats()

    chats.open('chat-a', saved)

    expect(texts(chats, 'chat-a')).toEqual(['Hi', 'Hello!'])
    expect(chats.open('chat-a').status()).toBe('ready')
  })

  it('keeps an open chat as it is when it is opened again, such as while it replies', () => {
    const chats = createOpenChats()
    chats.open('chat-a').send('To A')
    chats.apply(start('chat-a'))

    chats.open('chat-a', [])

    expect(chats.open('chat-a').status()).toBe('streaming')
  })

  it('forgets a closed chat', () => {
    const chats = createOpenChats()
    chats.open('chat-a').send('To A')

    chats.close('chat-a')

    expect(chats.isOpen('chat-a')).toBe(false)
    expect(chats.open('chat-a').messages()).toEqual([])
  })

  it('keeps the turns in the array the wrapper gives, so the page can make them reactive', () => {
    const made: Turn[][] = []
    const chats = createOpenChats((turns) => {
      made.push(turns)
      return turns
    })

    chats.open('chat-a').send('Hi')

    expect(made).toHaveLength(1)
    expect(made[0]!.map(({ prompt }) => prompt)).toEqual(['Hi'])
  })
})
