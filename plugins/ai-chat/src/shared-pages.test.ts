import { describe, expect, it } from 'vitest'
import type { Turn } from './conversation'
import { storedSharedPages, withSharedNames, type SharedPage } from './shared-pages'

const turn = (id: number, prompt: string): Turn => ({ id: `turn-${id}`, prompt, status: 'completed', items: [] })
const page = (key: string, name: string, sessionId = 'session-b'): SharedPage => ({ sessionId, key, name })
const named = (turns: Turn[]) => turns.map(({ prompt, shared }) => [prompt, shared])

describe('withSharedNames', () => {
  // The key is the prompt itself in these tests.
  const keyOf = (prompt: string) => prompt

  it('names the turns of the session that shared a page, matched in order by their prompts', () => {
    const turns = [turn(1, 'A'), turn(2, 'B'), turn(3, 'A'), turn(4, 'C')]
    const shared = [page('A', 'Weekly plan'), page('A', 'Notes'), page('C', '/inbox')]

    expect(named(withSharedNames(turns, shared, 'session-b', keyOf))).toEqual([
      ['A', 'Weekly plan'],
      ['B', undefined],
      ['A', 'Notes'],
      ['C', '/inbox']
    ])
  })

  // A chat shows the transcript of its last session only (an earlier one could not be resumed).
  it("ignores what another session's turns shared", () => {
    const turns = [turn(1, 'A')]
    expect(named(withSharedNames(turns, [page('A', 'Old', 'session-a')], 'session-b', keyOf))).toEqual([
      ['A', undefined]
    ])
  })

  it('leaves the turns as they were, without a session', () => {
    const turns = [turn(1, 'A')]
    expect(withSharedNames(turns, [page('A', 'Plan')], undefined, keyOf)).toEqual(turns)
  })
})

describe('storedSharedPages', () => {
  const key = '0123456789abcdef'

  it('reads back the shared pages of a chat', () => {
    expect(storedSharedPages([{ sessionId: 's', key, name: 'Weekly plan' }])).toEqual([
      { sessionId: 's', key, name: 'Weekly plan' }
    ])
  })

  // The index is in the unencrypted, editable storage.
  it('drops what is not a shared page', () => {
    expect(storedSharedPages('nope')).toEqual([])
    expect(
      storedSharedPages([
        null,
        { sessionId: 's', key: 'not-hex', name: 'A' },
        { sessionId: 's', key, name: '' },
        { sessionId: 's', key, name: 'x'.repeat(201) },
        { sessionId: 1, key, name: 'A' },
        { sessionId: 's', key, name: 'Kept', extra: true }
      ])
    ).toEqual([{ sessionId: 's', key, name: 'Kept' }])
  })
})
