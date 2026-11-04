import { describe, expect, it } from 'vitest'
import { chatTitle, deleteConfirmation, transcriptTurns } from './history'

describe('chat title', () => {
  it("is the chat's first message", () => {
    expect(chatTitle('What is a monad?')).toBe('What is a monad?')
  })

  it('keeps the first line only, with its spaces collapsed', () => {
    expect(chatTitle('  Fix   this\tbug  \nThe stack trace follows')).toBe('Fix this bug')
  })

  it('is cut at 60 characters, with an ellipsis', () => {
    const title = chatTitle('word '.repeat(30))
    expect(title).toHaveLength(60)
    expect(title.endsWith('…')).toBe(true)
  })

  it('is "New chat" for a message with no text on its first line', () => {
    expect(chatTitle('   ')).toBe('New chat')
  })
})

const user = (uuid: string, content: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'user',
  uuid,
  message: { role: 'user', content },
  ...extra
})
const assistant = (uuid: string, content: unknown[], extra: Record<string, unknown> = {}) => ({
  type: 'assistant',
  uuid,
  message: { role: 'assistant', content },
  ...extra
})

describe('transcript turns', () => {
  it('rebuilds each turn: the user message, then the reply text and thinking, ended', () => {
    const turns = transcriptTurns([
      { type: 'queue-operation', operation: 'enqueue' },
      user('u1', 'Hi'),
      assistant('a1', [{ type: 'thinking', thinking: 'A greeting.' }]),
      assistant('a2', [{ type: 'text', text: 'Hello!' }]),
      user('u2', [{ type: 'text', text: 'And then?' }]),
      assistant('a3', [{ type: 'text', text: 'Then ' }, { type: 'text', text: 'more.' }])
    ])

    expect(turns).toEqual([
      {
        id: 'turn-1',
        prompt: 'Hi',
        status: 'completed',
        items: [
          { id: 'a1:0', kind: 'thinking', text: 'A greeting.', streaming: false },
          { id: 'a2:0', kind: 'text', text: 'Hello!', streaming: false }
        ]
      },
      {
        id: 'turn-2',
        prompt: 'And then?',
        status: 'completed',
        items: [
          { id: 'a3:0', kind: 'text', text: 'Then ', streaming: false },
          { id: 'a3:1', kind: 'text', text: 'more.', streaming: false }
        ]
      }
    ])
  })

  it("skips tool results, meta and sidechain messages: they are no user's turn", () => {
    const turns = transcriptTurns([
      user('u1', 'Hi'),
      user('m1', 'Caveat: local command', { isMeta: true }),
      user('t1', [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]),
      user('s1', 'Subagent prompt', { isSidechain: true }),
      assistant('s2', [{ type: 'text', text: 'Subagent reply' }], { isSidechain: true }),
      assistant('a1', [{ type: 'tool_use', id: 't', name: 'Read', input: {} }]),
      assistant('a2', [{ type: 'text', text: 'Done.' }])
    ])

    expect(turns).toEqual([
      {
        id: 'turn-1',
        prompt: 'Hi',
        status: 'completed',
        items: [{ id: 'a2:0', kind: 'text', text: 'Done.', streaming: false }]
      }
    ])
  })

  // The agent saves a refused API request as a made-up reply holding its error text.
  it('shows an API error the agent saved as the reply as the error of a failed turn', () => {
    const turns = transcriptTurns([
      user('u1', 'Hi'),
      assistant('a1', [{ type: 'text', text: 'Invalid API key · Fix external API key' }], {
        isApiErrorMessage: true,
        error: 'authentication_failed'
      })
    ])

    expect(turns).toEqual([
      {
        id: 'turn-1',
        prompt: 'Hi',
        status: 'error',
        items: [
          {
            id: 'a1',
            kind: 'error',
            text:
              'Anthropic refused the API key. Check it in Settings → General. ' +
              '(Invalid API key · Fix external API key)'
          }
        ]
      }
    ])
  })

  it('keeps the images sent with a message, even with no text, as data URLs', () => {
    const image = (data: string) => ({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data }
    })
    const turns = transcriptTurns([
      user('u1', [image('AAAA'), { type: 'text', text: 'What is this?' }]),
      assistant('a1', [{ type: 'text', text: 'A square.' }]),
      user('u2', [image('BBBB')]),
      assistant('a2', [{ type: 'text', text: 'A circle.' }])
    ])

    expect(turns).toEqual([
      {
        id: 'turn-1',
        prompt: 'What is this?',
        images: ['data:image/png;base64,AAAA'],
        status: 'completed',
        items: [{ id: 'a1:0', kind: 'text', text: 'A square.', streaming: false }]
      },
      {
        id: 'turn-2',
        prompt: '',
        images: ['data:image/png;base64,BBBB'],
        status: 'completed',
        items: [{ id: 'a2:0', kind: 'text', text: 'A circle.', streaming: false }]
      }
    ])
  })

  it('ignores entries it cannot read', () => {
    expect(
      transcriptTurns([
        { type: 'user' },
        { type: 'assistant', message: 'oops' },
        assistant('a0', [{ type: 'text', text: 'Before any user message' }]),
        user('u1', 42)
      ])
    ).toEqual([])
  })
})

describe('deleting a chat', () => {
  const chat = { id: 'chat-1', title: 'Fix the build', createdAt: 1, updatedAt: 2 }

  it('needs no confirmation for a chat without a worktree', () => {
    expect(deleteConfirmation(chat)).toBeUndefined()
  })

  it("is confirmed first for a chat in its own worktree: the worktree's uncommitted changes go", () => {
    const confirmation = deleteConfirmation({ ...chat, worktree: true })
    expect(confirmation?.title).toBe('Delete "Fix the build"?')
    expect(confirmation?.description).toMatch(/uncommitted changes in its worktree are discarded/)
  })
})
