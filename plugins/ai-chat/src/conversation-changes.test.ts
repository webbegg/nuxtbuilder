// The files a turn changed, as a part of its reply.
import { describe, expect, it } from 'vitest'
import { createConversation } from './conversation'

const AT = 1_700_000_000_000
const FROM = 'a'.repeat(40)
const TO = 'b'.repeat(40)
const FILES = [{ path: 'src/a.ts', additions: 2, deletions: 1 }]

describe('conversation', () => {
  it('shows the files a turn changed after its reply, and keeps them once it ends', () => {
    const conversation = createConversation()
    conversation.send('Edit it')
    conversation.apply({ type: 'turn-start', at: AT })
    conversation.apply({ type: 'item-start', item: { id: 'm:0', kind: 'text', text: 'Done' } })
    conversation.apply({ type: 'item-end', id: 'm:0' })

    conversation.apply({ type: 'files-changed', from: FROM, to: TO, files: FILES })
    conversation.apply({ type: 'turn-end', at: AT, status: 'completed' })

    expect(conversation.messages()[1]!.parts).toEqual([
      { type: 'text', text: 'Done', state: 'done' },
      { type: 'data-changes', data: { from: FROM, to: TO, files: FILES } }
    ])
  })
})
