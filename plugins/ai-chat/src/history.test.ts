import { describe, expect, it, vi } from 'vitest'
import { SHOW_CARD_TOOL } from './card'
import { chatTitle, createChatDeleter, deleteConfirmation, transcriptTurns, type ChatSummary } from './history'
import { buildTimeline } from './timeline'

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

  it("skips meta and sidechain messages and tool results as turns: they are no user's turn", () => {
    const turns = transcriptTurns([
      user('u1', 'Hi'),
      user('m1', 'Caveat: local command', { isMeta: true }),
      user('s1', 'Subagent prompt', { isSidechain: true }),
      assistant('s2', [{ type: 'text', text: 'Subagent reply' }], { isSidechain: true }),
      user('t1', [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]),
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

  it('restores the tool calls of a reply, in order, with their outputs', () => {
    const turns = transcriptTurns([
      user('u1', 'Fix it'),
      assistant('a1', [
        { type: 'text', text: 'Looking.' },
        { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a.ts' } }
      ]),
      user('r1', [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'const a = 1' }] }]),
      assistant('a2', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'false' } }]),
      user('r2', [{ type: 'tool_result', tool_use_id: 't2', content: 'exit 1', is_error: true }]),
      assistant('a3', [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'sleep 9' } }]),
      assistant('a4', [{ type: 'text', text: 'Fixed.' }])
    ])

    expect(turns[0]?.items).toEqual([
      { id: 'a1:0', kind: 'text', text: 'Looking.', streaming: false },
      { id: 't1', kind: 'tool', name: 'Read', input: { file_path: 'a.ts' }, status: 'done', output: 'const a = 1' },
      { id: 't2', kind: 'tool', name: 'Bash', input: { command: 'false' }, status: 'error', output: 'exit 1' },
      // A call the transcript holds no result of was cut short.
      { id: 't3', kind: 'tool', name: 'Bash', input: { command: 'sleep 9' }, status: 'stopped', output: '' },
      { id: 'a4:0', kind: 'text', text: 'Fixed.', streaming: false }
    ])
  })

  it('gives a reopened chat back the cards Claude showed, in place', () => {
    const card = { title: 'Today', blocks: [{ type: 'text', text: 'Two meetings.' }] }
    const [turn] = transcriptTurns([
      user('u1', 'My day?'),
      assistant('a1', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a.ts' } }]),
      user('r1', [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }]),
      assistant('a2', [{ type: 'tool_use', id: 'c1', name: SHOW_CARD_TOOL, input: card }]),
      user('r2', [{ type: 'tool_result', tool_use_id: 'c1', content: '{"shown":true}' }]),
      assistant('a3', [{ type: 'text', text: 'Here it is.' }])
    ])

    // A reopened turn has no times, so it never folds: its rows show as they are.
    const timeline = buildTimeline(turn!)
    expect(timeline.rows.map((row) => row.type)).toEqual(['tools', 'card', 'text'])
    expect(timeline.rows[1]).toEqual({ type: 'card', id: 'c1', card })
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
              'Anthropic refused the API key. Check it in Settings → Claude. ' +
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

describe('createChatDeleter', () => {
  const plain: ChatSummary = { id: 'a', title: 'Plain', createdAt: 1, updatedAt: 1 }
  const worktree: ChatSummary = { id: 'b', title: 'In a worktree', createdAt: 1, updatedAt: 1, worktree: true }

  function deleter(chats: ChatSummary[], answer: () => Promise<boolean>) {
    const confirm = vi.fn(answer)
    const remove = vi.fn<(id: string) => Promise<void>>(async () => {})
    const remove_ = createChatDeleter({ find: id => chats.find(chat => chat.id === id), confirm, remove })
    return { remove_, confirm, remove }
  }

  it('deletes a chat that loses nothing without asking', async () => {
    const { remove_, confirm, remove } = deleter([plain], async () => true)
    await remove_('a')
    expect(confirm).not.toHaveBeenCalled()
    expect(remove).toHaveBeenCalledWith('a')
  })

  it('asks before deleting a chat in a worktree, as a destructive action', async () => {
    const { remove_, confirm, remove } = deleter([worktree], async () => false)
    await remove_('b')
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Delete "In a worktree"?',
      confirmLabel: 'Delete the chat',
      cancelLabel: 'Keep the chat',
      color: 'error'
    }))
    expect(remove).not.toHaveBeenCalled()
  })

  it('asks once when delete is pressed again while it asks', async () => {
    let answer!: (value: boolean) => void
    const { remove_, confirm, remove } = deleter([worktree], () => new Promise(resolve => (answer = resolve)))

    const first = remove_('b')
    const second = remove_('b')
    answer(true)
    await Promise.all([first, second])

    expect(confirm).toHaveBeenCalledOnce()
    expect(remove).toHaveBeenCalledOnce()
  })

  it('does not delete a chat that went away while it asked', async () => {
    const chats = [worktree]
    let answer!: (value: boolean) => void
    const { remove_, remove } = deleter(chats, () => new Promise(resolve => (answer = resolve)))

    const pending = remove_('b')
    chats.length = 0
    answer(true)
    await pending

    expect(remove).not.toHaveBeenCalled()
  })

  it('can delete the chat again once the first attempt is over', async () => {
    const { remove_, remove } = deleter([plain], async () => true)
    await remove_('a')
    await remove_('a')
    expect(remove).toHaveBeenCalledTimes(2)
  })
})
