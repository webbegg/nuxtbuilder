// Ported from cclient's `src/renderer/src/chat/timeline.test.js`. The reducer half of cclient's
// `applyEvent` is the conversation's `apply`, so those cases run through `createConversation`.
import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { createConversation, type Turn } from './conversation'
import type { ChatEvent } from './events'
import {
  buildTimeline,
  formatDuration,
  summarizeTools,
  toolDetail,
  toolLabel,
  toolTitle,
  toolStatusIcon
} from './timeline'
import { A2UI_CATALOG_ID, actionPrompt, SHOW_UI_TOOL, surfaceOf, type A2uiAction } from './a2ui'
import { SHOW_CARD_TOOL } from './card'

/** The turn `events` build after `turn-start` at 1000, ended at 5000 with `status` if given. */
function turnFrom(events: ChatEvent[], status?: Turn['status']): Turn {
  const turns: Turn[] = []
  const conversation = createConversation(turns)
  conversation.send('hi')
  conversation.apply({ type: 'turn-start', at: 1000 })
  for (const event of events) conversation.apply(event)
  if (status && status !== 'running') conversation.apply({ type: 'turn-end', at: 5000, status })
  return turns[0]!
}

const tool = (id: string, name: string, input: Record<string, unknown> = {}): ChatEvent => ({
  type: 'tool-start',
  item: { id, kind: 'tool', name, input, status: 'running' }
})
const CARD = { title: 'Today', blocks: [{ type: 'text', text: 'Two meetings.' }] }
const showCard = (id: string, input: unknown = CARD): ChatEvent => ({
  type: 'tool-start',
  item: { id, kind: 'tool', name: SHOW_CARD_TOOL, input, status: 'running' }
})
/** A show-card call that ran: the card is shown. */
const shownCard = (id: string): ChatEvent[] => [showCard(id), { type: 'tool-end', id, status: 'done', output: '{"shown":true}' }]
const text = (id: string, value: string): ChatEvent[] => [
  { type: 'item-start', item: { id, kind: 'text', text: '' } },
  { type: 'item-delta', id, text: value },
  { type: 'item-end', id }
]

describe('the conversation as the timeline reducer', () => {
  it('streams text and settles tools', () => {
    const turn = turnFrom([
      { type: 'item-start', item: { id: 'a', kind: 'text', text: '' } },
      { type: 'item-delta', id: 'a', text: 'Hel' },
      { type: 'item-delta', id: 'a', text: 'lo' },
      tool('t1', 'Bash', { command: 'ls' }),
      { type: 'tool-end', id: 't1', status: 'done', output: 'file' }
    ])

    expect(turn.items[0]).toEqual({ id: 'a', kind: 'text', text: 'Hello', streaming: true })
    expect(turn.items[1]).toEqual({
      id: 't1',
      kind: 'tool',
      name: 'Bash',
      input: { command: 'ls' },
      status: 'done',
      output: 'file'
    })
    expect(turn.status).toBe('running')
    expect(turn.startedAt).toBe(1000)
  })

  it('shows a tool call once when it starts twice', () => {
    const turn = turnFrom([tool('t1', 'Bash'), tool('t1', 'Bash')])

    expect(turn.items.map((item) => item.id)).toEqual(['t1'])
  })

  it('removes a resolved approval and marks a denied tool as denied', () => {
    const turn = turnFrom([
      tool('t1', 'Bash'),
      { type: 'approval-request', requestId: 'r1', toolUseId: 't1', toolName: 'Bash', input: {} },
      { type: 'approval-resolved', requestId: 'r1', allow: false },
      { type: 'tool-end', id: 't1', status: 'error', output: 'The user denied this action.' },
      tool('t2', 'Bash'),
      { type: 'approval-request', requestId: 'r2', toolUseId: 't2', toolName: 'Bash', input: {} }
    ])

    expect(turn.items[0]).toMatchObject({ status: 'denied', output: 'The user denied this action.' })
    expect(turn.items.map((item) => item.kind)).toEqual(['tool', 'tool', 'approval'])
    expect(turn.items[2]).toMatchObject({ data: { requestId: 'r2' } })
  })

  it('shows a question card until it is answered, leaving its tool running', () => {
    const questions = [{ question: 'Which?', header: 'Pick', multiSelect: false, options: [] }]
    const turns: Turn[] = []
    const conversation = createConversation(turns)
    conversation.send('hi')
    conversation.apply(tool('t1', 'AskUserQuestion'))
    conversation.apply({ type: 'question-request', requestId: 'q1', toolUseId: 't1', questions })

    expect(buildTimeline(turns[0]!).rows.at(-1)?.type).toBe('question')

    conversation.apply({ type: 'approval-resolved', requestId: 'q1', allow: true })
    expect(turns[0]!.items.map((item) => [item.kind, 'status' in item && item.status])).toEqual([
      ['tool', 'running']
    ])
  })

  it('records the status and duration at turn-end and stops streaming and running tools', () => {
    const turn = turnFrom(
      [{ type: 'item-start', item: { id: 'a', kind: 'text', text: '' } }, tool('t1', 'Bash')],
      'stopped'
    )

    expect(turn.status).toBe('stopped')
    expect(turn.startedAt).toBe(1000)
    expect(turn.endedAt).toBe(5000)
    expect(turn.items[0]).toMatchObject({ streaming: false })
    expect(turn.items[1]).toMatchObject({ status: 'stopped' })
  })
})

describe('buildTimeline', () => {
  it('never folds a running turn', () => {
    const timeline = buildTimeline(turnFrom([...text('a', 'Look'), tool('t1', 'Read')]))

    expect(timeline.fold).toBeNull()
    expect(timeline.rows.map((row) => row.type)).toEqual(['text', 'tools'])
  })

  it('folds everything before the last assistant message once done', () => {
    const timeline = buildTimeline(
      turnFrom(
        [
          { type: 'item-start', item: { id: 'th', kind: 'thinking', text: '' } },
          ...text('a', 'Checking'),
          tool('t1', 'Read', { file_path: '/x' }),
          tool('t2', 'Bash', { command: 'ls' }),
          ...text('b', 'Done'),
          { type: 'error', text: 'late warning' }
        ],
        'completed'
      )
    )

    expect(timeline.fold?.rows.map((row) => row.type)).toEqual(['thinking', 'text', 'tools'])
    const tools = timeline.fold?.rows[2]
    expect(tools?.type === 'tools' && tools.tools.length).toBe(2)
    expect(tools?.type === 'tools' && tools.summary).toBe('Read 1 file, ran 1 command')
    expect(timeline.fold?.label).toBe('Worked for 4s')
    expect(timeline.final?.id).toBe('b')
    expect(timeline.rows.map((row) => row.type)).toEqual(['error'])
  })

  it('labels stopped turns and skips the fold when there is no message', () => {
    const stopped = buildTimeline(turnFrom([tool('t1', 'Bash'), ...text('a', 'Partial')], 'stopped'))
    expect(stopped.fold?.label).toBe('Stopped after 4s')

    const toolsOnly = buildTimeline(turnFrom([tool('t1', 'Bash')], 'completed'))
    expect(toolsOnly.fold).toBeNull()
    expect(toolsOnly.final).toBeNull()
    expect(toolsOnly.rows.map((row) => row.type)).toEqual(['tools'])
  })

  it('skips the fold when nothing came before the final message', () => {
    const timeline = buildTimeline(turnFrom(text('a', 'Hi'), 'completed'))

    expect(timeline.fold).toBeNull()
    expect(timeline.final?.id).toBe('a')
    expect(timeline.rows).toEqual([])
  })

  it('does not fold a turn whose times are unknown, such as one reopened from history', () => {
    const turn: Turn = {
      id: 'turn-1',
      prompt: 'hi',
      status: 'completed',
      items: [
        { id: 'th', kind: 'thinking', text: 'Hmm', streaming: false },
        { id: 'a', kind: 'text', text: 'Hi', streaming: false }
      ]
    }

    const timeline = buildTimeline(turn)

    expect(timeline.fold).toBeNull()
    expect(timeline.final).toBeNull()
    expect(timeline.rows.map((row) => row.type)).toEqual(['thinking', 'text'])
  })
})

describe('cards in the timeline', () => {
  it('shows a show-card call as a card of its own, between the tool groups', () => {
    const timeline = buildTimeline(turnFrom([tool('t1', 'Read'), showCard('c1'), tool('t2', 'Read')]))

    expect(timeline.rows.map((row) => row.type)).toEqual(['tools', 'card', 'tools'])
    const card = timeline.rows[1]
    expect(card?.type === 'card' && card.card).toEqual(CARD)
  })

  it('keeps the cards out of the fold, after it and before the final answer', () => {
    const timeline = buildTimeline(
      turnFrom([tool('t1', 'Read'), ...shownCard('c1'), ...text('a', 'Checking'), ...shownCard('c2'), ...text('b', 'Done')], 'completed')
    )

    expect(timeline.fold?.rows.map((row) => row.type)).toEqual(['tools', 'text'])
    expect(timeline.cards.map((row) => row.id)).toEqual(['c1', 'c2'])
    expect(timeline.final?.id).toBe('b')
    expect(buildTimeline(turnFrom([showCard('c1')], 'running')).cards).toEqual([])
  })

  it('draws an A2UI surface for a show-ui call the catalog takes, like a card', () => {
    const input = {
      messages: [
        { version: '1.0', createSurface: { surfaceId: 'day', catalogId: A2UI_CATALOG_ID, components: [{ id: 'root', component: 'Text', text: 'Hi' }] } }
      ]
    }
    const ui = (id: string, value: unknown): ChatEvent[] => [
      { type: 'tool-start', item: { id, kind: 'tool', name: SHOW_UI_TOOL, input: value, status: 'running' } },
      { type: 'tool-end', id, status: 'done', output: '{}' }
    ]
    const timeline = buildTimeline(turnFrom([tool('t1', 'Read'), ...ui('u1', input), ...text('b', 'Done')], 'completed'))
    expect(timeline.cards).toEqual([{ type: 'surface', id: 'u1', surface: (surfaceOf(input) as { surface: unknown }).surface }])

    const refused = buildTimeline(turnFrom(ui('u2', { messages: [] })))
    expect(refused.rows.map((row) => row.type)).toEqual(['tools'])
  })

  it('draws no card for a show-card call that failed or was stopped', () => {
    const failed = buildTimeline(turnFrom([showCard('c1'), { type: 'tool-end', id: 'c1', status: 'error', output: 'x' }]))
    expect(failed.rows.map((row) => row.type)).toEqual(['tools'])
    const stopped = buildTimeline(turnFrom([showCard('c1')], 'stopped'))
    expect(stopped.rows.map((row) => row.type)).toEqual(['tools'])
    const shown = buildTimeline(turnFrom([showCard('c1'), { type: 'tool-end', id: 'c1', status: 'done', output: '{}' }]))
    expect(shown.rows.map((row) => row.type)).toEqual(['card'])
  })

  it('leaves a show-card call whose card the catalog refuses as a tool call', () => {
    const timeline = buildTimeline(turnFrom([showCard('c1', { title: 'x', blocks: [{ type: 'html' }] })]))
    expect(timeline.rows.map((row) => row.type)).toEqual(['tools'])
  })
})

describe('summarizeTools', () => {
  it('counts tools per category in first-seen order', () => {
    const summary = summarizeTools(
      ['Bash', 'Read', 'Read', 'Edit', 'Grep', 'WebFetch', 'TodoWrite', 'Bash'].map((name) => ({ name }))
    )

    expect(summary).toBe(
      'Ran 2 commands, read 2 files, changed 1 file, searched code 1 time, fetched 1 page, used 1 tool'
    )
  })
})

describe('toolLabel', () => {
  it('shows the most useful input for each tool', () => {
    expect(toolLabel({ name: 'Bash', input: { command: 'ls -la' } })).toBe('ls -la')
    expect(toolLabel({ name: 'Read', input: { file_path: '/a/b.js' } })).toBe('/a/b.js')
    expect(toolLabel({ name: 'Grep', input: { pattern: 'foo' } })).toBe('foo')
    expect(toolLabel({ name: 'WebFetch', input: { url: 'https://x.dev' } })).toBe('https://x.dev')
    expect(toolLabel({ name: 'Task', input: { description: 'Explore' } })).toBe('Explore')
    expect(toolLabel({ name: 'Mystery', input: {} })).toBe('Mystery')
    expect(toolLabel({ name: 'Mystery', input: null })).toBe('Mystery')
  })

  it('shows an app action\'s first text input, or nothing', () => {
    expect(toolLabel({ name: 'mcp__app__tasks__add', input: { done: true, title: 'Ship it' } })).toBe('Ship it')
    expect(toolLabel({ name: 'mcp__app__tasks__list', input: {} })).toBe('')
  })
})

describe('toolTitle', () => {
  it('names an app action by its plugin and name, and any other tool by its name', () => {
    expect(toolTitle('mcp__app__tasks__add')).toBe('tasks: add')
    expect(toolTitle('mcp__app__google-calendar__agenda')).toBe('google-calendar: agenda')
    expect(toolTitle('Bash')).toBe('Bash')
    expect(toolTitle('mcp__other__tool')).toBe('mcp__other__tool')
  })
})

describe('toolDetail', () => {
  it("shows a command as is and any other tool's input as JSON", () => {
    expect(toolDetail({ name: 'Bash', input: { command: 'ls -la' } })).toBe('ls -la')
    expect(toolDetail({ name: 'Read', input: { file_path: '/a' } })).toBe('{\n  "file_path": "/a"\n}')
  })
})

describe('toolStatusIcon', () => {
  it.each([
    ['running', 'i-lucide-loader-circle'],
    ['done', 'i-lucide-check'],
    ['error', 'i-lucide-x'],
    ['denied', 'i-lucide-ban'],
    ['stopped', 'i-lucide-square']
  ] as const)('shows a %s tool with %s', (status, icon) => {
    expect(toolStatusIcon(status)).toBe(icon)
  })
})

describe('formatDuration', () => {
  it('uses seconds, minutes, and hours', () => {
    expect(formatDuration(13_400)).toBe('13s')
    expect(formatDuration(223_000)).toBe('3m 43s')
    expect(formatDuration(3_720_000)).toBe('1h 2m')
  })
})

describe('the timeline in the conversation messages', () => {
  const partsOf = (events: ChatEvent[], end?: Turn['status']): UIMessage['parts'] => {
    const conversation = createConversation()
    conversation.send('hi')
    conversation.apply({ type: 'turn-start', at: 1000 })
    for (const event of events) conversation.apply(event)
    if (end && end !== 'running') conversation.apply({ type: 'turn-end', at: 5000, status: end })
    return conversation.messages()[1]!.parts
  }

  it('gives a surface its tool call id, so the chat keeps it mounted as the turn folds', () => {
    const input = {
      messages: [
        { version: '1.0', createSurface: { surfaceId: 'day', catalogId: A2UI_CATALOG_ID, components: [{ id: 'root', component: 'Text', text: 'Hi' }] } }
      ]
    }
    const parts = partsOf([
      { type: 'tool-start', item: { id: 'u1', kind: 'tool', name: SHOW_UI_TOOL, input, status: 'running' } },
      { type: 'tool-end', id: 'u1', status: 'done', output: '{}' }
    ])
    expect(parts).toContainEqual({ type: 'data-surface', data: { id: 'u1', surface: expect.objectContaining({ surfaceId: 'day' }) } })
  })

  it('shows a message a button sent as its text, then the action it carries', () => {
    const action: A2uiAction = {
      version: '1.0',
      action: { name: 'send', surfaceId: 'day', sourceComponentId: 'go', timestamp: 'now', context: { reason: 'x' } }
    }
    const conversation = createConversation()
    conversation.send(actionPrompt(action, 'Send'))
    expect(conversation.messages()[0]!.parts).toEqual([
      { type: 'text', text: 'Send' },
      { type: 'data-action', data: { action } }
    ])
  })

  it('groups consecutive tool calls with their summary while the turn runs', () => {
    const parts = partsOf([
      ...text('a', 'Look'),
      tool('t1', 'Bash', { command: 'ls' }),
      { type: 'tool-end', id: 't1', status: 'done', output: 'a.txt' },
      tool('t2', 'Read', { file_path: '/a.txt' })
    ])

    expect(parts).toEqual([
      { type: 'text', text: 'Look', state: 'done' },
      {
        type: 'data-tools',
        data: {
          summary: 'Ran 1 command, read 1 file',
          tools: [
            { id: 't1', kind: 'tool', name: 'Bash', input: { command: 'ls' }, status: 'done', output: 'a.txt' },
            { id: 't2', kind: 'tool', name: 'Read', input: { file_path: '/a.txt' }, status: 'running', output: '' }
          ]
        }
      }
    ])
  })

  it('folds the work before the final answer once the turn ends', () => {
    const parts = partsOf(
      [
        { type: 'item-start', item: { id: 'th', kind: 'thinking', text: 'Plan' } },
        { type: 'item-end', id: 'th' },
        tool('t1', 'Bash', { command: 'ls' }),
        { type: 'tool-end', id: 't1', status: 'done', output: 'a.txt' },
        ...text('b', 'Done'),
        { type: 'error', text: 'late warning' }
      ],
      'completed'
    )

    expect(parts).toEqual([
      {
        type: 'data-fold',
        data: {
          label: 'Worked for 4s',
          parts: [
            { type: 'reasoning', text: 'Plan', state: 'done' },
            {
              type: 'data-tools',
              data: {
                summary: 'Ran 1 command',
                tools: [
                  { id: 't1', kind: 'tool', name: 'Bash', input: { command: 'ls' }, status: 'done', output: 'a.txt' }
                ]
              }
            }
          ]
        }
      },
      { type: 'text', text: 'Done', state: 'done' },
      { type: 'data-error', data: 'late warning' }
    ])
  })

  it('puts the cards of folded work between the fold and the final answer', () => {
    const parts = partsOf([tool('t1', 'Read'), ...shownCard('c1'), ...text('b', 'Done')], 'completed')

    expect(parts.map((part) => part.type)).toEqual(['data-fold', 'data-card', 'text'])
    expect(parts[1]).toEqual({ type: 'data-card', data: { card: CARD } })
  })
})
