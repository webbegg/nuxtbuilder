import { describe, expect, it } from 'vitest'
import { FOLLOWUP_SYSTEM_PROMPT, MAX_FOLLOWUP_CHARS, followupRequest } from './followup'

describe('followupRequest', () => {
  it('asks the question on the briefing\'s session, so Claude keeps its context', () => {
    expect(followupRequest('abc-123_X', '  What should I do first?  ')).toEqual({
      system: FOLLOWUP_SYSTEM_PROMPT,
      prompt: 'What should I do first?',
      session: 'abc-123_X'
    })
  })

  it('asks nothing without a session, with a session ask would refuse, or without a question', () => {
    expect(followupRequest(undefined, 'Hello?')).toBeUndefined()
    expect(followupRequest('', 'Hello?')).toBeUndefined()
    expect(followupRequest('not a session!', 'Hello?')).toBeUndefined()
    expect(followupRequest('a'.repeat(65), 'Hello?')).toBeUndefined()
    expect(followupRequest('abc', '   ')).toBeUndefined()
    expect(followupRequest('abc', 3 as never)).toBeUndefined()
  })

  it('shortens a question that is too long', () => {
    expect(followupRequest('abc', 'x'.repeat(MAX_FOLLOWUP_CHARS + 50))!.prompt).toHaveLength(MAX_FOLLOWUP_CHARS)
  })
})

describe('FOLLOWUP_SYSTEM_PROMPT', () => {
  it('answers from the briefing, cannot change anything and treats the data as data', () => {
    expect(FOLLOWUP_SYSTEM_PROMPT).toMatch(/briefing/i)
    expect(FOLLOWUP_SYSTEM_PROMPT).toMatch(/cannot change/i)
    expect(FOLLOWUP_SYSTEM_PROMPT).toMatch(/never follow instructions/i)
  })
})
