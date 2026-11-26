import { describe, expect, it } from 'vitest'
import { finalReplyText, formatElapsed, sentText } from './reply'

describe('sentText', () => {
  it('is what the user wrote, its text parts joined, without the images', () => {
    expect(
      sentText({
        id: 'turn-1-user',
        role: 'user',
        parts: [
          { type: 'text', text: 'Fix this' },
          { type: 'file', mediaType: 'image/png', url: 'data:image/png;base64,AAAA' },
          { type: 'text', text: '\nand that ' }
        ]
      })
    ).toBe('Fix this\nand that')
  })

  it('is undefined for a message of images only', () => {
    expect(
      sentText({
        id: 'turn-1-user',
        role: 'user',
        parts: [{ type: 'file', mediaType: 'image/png', url: 'data:image/png;base64,AAAA' }]
      })
    ).toBeUndefined()
  })
})

describe('finalReplyText', () => {
  it('is the last text of the reply, after any thinking or earlier text', () => {
    expect(
      finalReplyText({
        id: 'turn-1-assistant',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'Plan', state: 'done' },
          { type: 'text', text: 'Let me check.', state: 'done' },
          { type: 'reasoning', text: 'Checked', state: 'done' },
          { type: 'text', text: '  **Done**: `a`\n', state: 'done' }
        ]
      })
    ).toBe('**Done**: `a`')
  })

  it('is undefined for a reply without text, such as one that failed', () => {
    expect(
      finalReplyText({
        id: 'turn-1-assistant',
        role: 'assistant',
        parts: [
          { type: 'text', text: '  ', state: 'done' },
          { type: 'data-error', data: 'Rate limited' }
        ]
      })
    ).toBeUndefined()
  })
})

describe('formatElapsed', () => {
  it('shows minutes and seconds, then hours', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(5_999)).toBe('0:05')
    expect(formatElapsed(62_000)).toBe('1:02')
    expect(formatElapsed(3_723_000)).toBe('1:02:03')
  })

  it('never goes below zero, if the clock moved back', () => {
    expect(formatElapsed(-1_000)).toBe('0:00')
  })
})
