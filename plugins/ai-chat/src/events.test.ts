// Ported from cclient's `src/main/claudeEvents.test.js`.
import { describe, expect, it } from 'vitest'
import { createTranslator, MAX_OUTPUT_CHARS, type AgentMessage } from './events'

const streamEvent = (event: Record<string, unknown>, parent: string | null = null): AgentMessage => ({
  type: 'stream_event',
  parent_tool_use_id: parent,
  event
})

describe('event translator', () => {
  it('streams text and thinking blocks as items keyed by message and block index', () => {
    const translate = createTranslator()
    const events = [
      streamEvent({ type: 'message_start', message: { id: 'msg1' } }),
      streamEvent({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'Hmm' }
      }),
      streamEvent({ type: 'content_block_stop', index: 0 }),
      streamEvent({ type: 'content_block_start', index: 1, content_block: { type: 'text' } }),
      streamEvent({
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'text_delta', text: 'Hi' }
      }),
      streamEvent({ type: 'content_block_stop', index: 1 })
    ].flatMap(translate)

    expect(events).toEqual([
      { type: 'item-start', item: { id: 'msg1:0', kind: 'thinking', text: '' } },
      { type: 'item-delta', id: 'msg1:0', text: 'Hmm' },
      { type: 'item-end', id: 'msg1:0' },
      { type: 'item-start', item: { id: 'msg1:1', kind: 'text', text: '' } },
      { type: 'item-delta', id: 'msg1:1', text: 'Hi' },
      { type: 'item-end', id: 'msg1:1' }
    ])
  })

  it('ignores tool_use stream blocks and subagent messages', () => {
    const translate = createTranslator()
    translate(streamEvent({ type: 'message_start', message: { id: 'msg1' } }))
    const events = [
      streamEvent({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use' } }),
      streamEvent({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta' } }),
      streamEvent({ type: 'content_block_stop', index: 0 }),
      streamEvent(
        { type: 'content_block_start', index: 1, content_block: { type: 'text' } },
        'toolu_parent'
      ),
      {
        type: 'assistant',
        parent_tool_use_id: 'toolu_parent',
        message: { content: [{ type: 'tool_use', id: 't9', name: 'Read', input: {} }] }
      }
    ].flatMap(translate)

    expect(events).toEqual([])
  })

  it('starts a tool item from the assistant snapshot', () => {
    const translate = createTranslator()
    const events = translate({
      type: 'assistant',
      parent_tool_use_id: null,
      message: {
        content: [
          { type: 'text', text: 'Running it' },
          { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }
        ]
      }
    })

    expect(events).toEqual([
      {
        type: 'tool-start',
        item: { id: 't1', kind: 'tool', name: 'Bash', input: { command: 'ls' }, status: 'running' }
      }
    ])
  })

  it('settles tools from tool_result blocks, flattening and truncating output', () => {
    const translate = createTranslator()
    const long = 'x'.repeat(MAX_OUTPUT_CHARS + 10)
    const events = translate({
      type: 'user',
      parent_tool_use_id: null,
      message: {
        content: [
          { type: 'tool_result', tool_use_id: 't1', content: 'ok' },
          {
            type: 'tool_result',
            tool_use_id: 't2',
            is_error: true,
            content: [{ type: 'text', text: 'boom' }, { type: 'image' }]
          },
          { type: 'tool_result', tool_use_id: 't3', content: long }
        ]
      }
    })

    expect(events.slice(0, 2)).toEqual([
      { type: 'tool-end', id: 't1', status: 'done', output: 'ok' },
      { type: 'tool-end', id: 't2', status: 'error', output: 'boom\n[image]' }
    ])
    const truncated = events[2]
    expect(truncated?.type === 'tool-end' && truncated.output).toHaveLength(
      MAX_OUTPUT_CHARS + '\n… (truncated)'.length
    )
    expect(truncated?.type === 'tool-end' && truncated.output.endsWith('… (truncated)')).toBe(true)
  })

  it('ignores plain user text and reports failed results as errors', () => {
    const translate = createTranslator()
    expect(
      translate({ type: 'user', parent_tool_use_id: null, message: { content: 'hello' } })
    ).toEqual([])
    expect(translate({ type: 'result', subtype: 'success', is_error: false })).toEqual([])
    expect(
      translate({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in' })
    ).toEqual([{ type: 'error', text: 'Not logged in' }])
    expect(
      translate({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['a', 'b']
      })
    ).toEqual([{ type: 'error', text: 'a\nb' }])
  })
})
