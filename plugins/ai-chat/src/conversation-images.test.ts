import { describe, expect, it } from 'vitest'
import { createConversation } from './conversation'

const PNG = 'data:image/png;base64,iVBORw0KGgo='
const WEBP = 'data:image/webp;base64,UklGRg=='

describe('conversation with images', () => {
  it("shows the sent images as the user message's files, before its text", () => {
    const conversation = createConversation()

    conversation.send('What is this?', [PNG, WEBP])

    expect(conversation.messages()).toEqual([
      {
        id: 'turn-1-user',
        role: 'user',
        parts: [
          { type: 'file', mediaType: 'image/png', url: PNG },
          { type: 'file', mediaType: 'image/webp', url: WEBP },
          { type: 'text', text: 'What is this?' }
        ]
      }
    ])
  })

  it('shows a message of images only with no empty text', () => {
    const conversation = createConversation()

    conversation.send('', [PNG])

    expect(conversation.messages()[0]!.parts).toEqual([
      { type: 'file', mediaType: 'image/png', url: PNG }
    ])
  })
})
