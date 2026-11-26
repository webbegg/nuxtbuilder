import { describe, expect, it } from 'vitest'
import { createConversation } from './conversation'

const AT = 1_700_000_000_000

describe('conversation', () => {
  it('shows the user message and waits for the reply once a message is sent', () => {
    const conversation = createConversation()

    conversation.send('Hi')

    expect(conversation.messages()).toEqual([
      { id: 'turn-1-user', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }
    ])
    expect(conversation.status()).toBe('submitted')
  })

  // The assistant panel's message names the page it shared (`Turn.shared`).
  it('names the page a message shared, after its text', () => {
    const conversation = createConversation()

    conversation.send('What is this?', [], AT, 'Weekly plan')

    expect(conversation.messages()).toEqual([
      {
        id: 'turn-1-user',
        role: 'user',
        parts: [
          { type: 'text', text: 'What is this?' },
          { type: 'data-shared', data: 'Weekly plan' }
        ]
      }
    ])
  })

  it('streams the reply into an assistant message, part by part', () => {
    const conversation = createConversation()
    conversation.send('Hi')

    conversation.apply({ type: 'turn-start', at: AT })
    conversation.apply({ type: 'item-start', item: { id: 'm:0', kind: 'thinking', text: '' } })
    conversation.apply({ type: 'item-delta', id: 'm:0', text: 'Greet back' })
    conversation.apply({ type: 'item-end', id: 'm:0' })
    conversation.apply({ type: 'item-start', item: { id: 'm:1', kind: 'text', text: '' } })
    conversation.apply({ type: 'item-delta', id: 'm:1', text: 'Hel' })
    conversation.apply({ type: 'item-delta', id: 'm:1', text: 'lo!' })

    expect(conversation.messages()[1]).toEqual({
      id: 'turn-1-assistant',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Greet back', state: 'done' },
        { type: 'text', text: 'Hello!', state: 'streaming' }
      ]
    })
    expect(conversation.status()).toBe('streaming')
  })

  it('is ready for the next message once the turn ends, closing what still streamed', () => {
    const conversation = createConversation()
    conversation.send('Hi')
    conversation.apply({ type: 'item-start', item: { id: 'm:0', kind: 'text', text: '' } })
    conversation.apply({ type: 'item-delta', id: 'm:0', text: 'Once upon' })

    conversation.apply({ type: 'turn-end', at: AT, status: 'stopped' })

    expect(conversation.messages()[1]?.parts).toEqual([
      { type: 'text', text: 'Once upon', state: 'done' }
    ])
    expect(conversation.status()).toBe('ready')
    expect(conversation.lastTurnStatus()).toBe('stopped')
  })

  it('shows errors in the reply', () => {
    const conversation = createConversation()
    conversation.send('Hi')

    conversation.apply({ type: 'error', text: 'Invalid API key' })
    conversation.apply({ type: 'turn-end', at: AT, status: 'error' })

    expect(conversation.messages()[1]).toEqual({
      id: 'turn-1-assistant',
      role: 'assistant',
      parts: [{ type: 'data-error', data: 'Invalid API key' }]
    })
    expect(conversation.lastTurnStatus()).toBe('error')
  })

  it('keeps each turn in order, applying events to the latest', () => {
    const conversation = createConversation()
    conversation.send('One')
    conversation.apply({ type: 'item-start', item: { id: 'a:0', kind: 'text', text: '' } })
    conversation.apply({ type: 'item-delta', id: 'a:0', text: 'First' })
    conversation.apply({ type: 'turn-end', at: AT, status: 'completed' })

    conversation.send('Two')
    conversation.apply({ type: 'item-start', item: { id: 'b:0', kind: 'text', text: '' } })
    conversation.apply({ type: 'item-delta', id: 'b:0', text: 'Second' })

    const texts = conversation
      .messages()
      .map(({ role, parts }) => [role, parts.map((part) => 'text' in part && part.text)])
    expect(texts).toEqual([
      ['user', ['One']],
      ['assistant', ['First']],
      ['user', ['Two']],
      ['assistant', ['Second']]
    ])
  })

  it('says since when its turn has been running, from the send until the turn ends', () => {
    const conversation = createConversation()
    const other = createConversation()
    expect(conversation.runningSince()).toBeUndefined()

    conversation.send('Hi', [], AT)
    other.send('Hello', [], AT + 5000)
    expect(conversation.runningSince()).toBe(AT)
    expect(other.runningSince()).toBe(AT + 5000)

    // The main module's clock takes over once the turn has started.
    conversation.apply({ type: 'turn-start', at: AT + 10 })
    expect(conversation.runningSince()).toBe(AT + 10)

    conversation.apply({ type: 'turn-end', at: AT + 20, status: 'completed' })
    expect(conversation.runningSince()).toBeUndefined()
    expect(other.runningSince()).toBe(AT + 5000)
  })

  it('ignores events when no turn was sent', () => {
    const conversation = createConversation()

    conversation.apply({ type: 'item-start', item: { id: 'm:0', kind: 'text', text: '' } })

    expect(conversation.messages()).toEqual([])
    expect(conversation.status()).toBe('ready')
  })
})

describe('approvals and questions in the conversation', () => {
  const approval = {
    type: 'approval-request' as const,
    requestId: 'r1',
    toolUseId: 't1',
    toolName: 'Bash',
    input: { command: 'ls' }
  }
  const question = {
    type: 'question-request' as const,
    requestId: 'r2',
    toolUseId: 't2',
    questions: [
      {
        question: 'Which?',
        header: '',
        multiSelect: false,
        options: [{ label: 'A', description: '' }]
      }
    ]
  }

  it('shows a pending approval and question as parts of the reply', () => {
    const conversation = createConversation()
    conversation.send('Clean up')

    conversation.apply(approval)
    conversation.apply(question)

    expect(conversation.messages()[1]).toEqual({
      id: 'turn-1-assistant',
      role: 'assistant',
      parts: [
        {
          type: 'data-approval',
          data: { requestId: 'r1', toolUseId: 't1', toolName: 'Bash', input: { command: 'ls' } }
        },
        {
          type: 'data-question',
          data: { requestId: 'r2', toolUseId: 't2', questions: question.questions }
        }
      ]
    })
    expect(conversation.status()).toBe('streaming')
  })

  it('removes an approval once it is settled', () => {
    const conversation = createConversation()
    conversation.send('Clean up')
    conversation.apply(approval)
    conversation.apply(question)

    conversation.apply({ type: 'approval-resolved', requestId: 'r1', allow: true })

    expect(conversation.messages()[1]!.parts.map(({ type }) => type)).toEqual(['data-question'])
  })

  it('removes the approvals still shown once the turn ends', () => {
    const conversation = createConversation()
    conversation.send('Clean up')
    conversation.apply(approval)
    conversation.apply({ type: 'item-start', item: { id: 'm:0', kind: 'text', text: 'Ok' } })

    conversation.apply({ type: 'turn-end', at: AT, status: 'stopped' })

    expect(conversation.messages()[1]!.parts).toEqual([
      { type: 'text', text: 'Ok', state: 'done' }
    ])
  })
})
