// Ported from cclient's `src/main/userMessage.test.js`.
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import { imagesProblem, MAX_IMAGES, parseImage, toPrompt } from './user-message'

const png = 'data:image/png;base64,iVBORw0KGgo='

/** The streamed prompt `toPrompt` makes of a message with images. */
function streamed(...args: Parameters<typeof toPrompt>): AsyncIterable<SDKUserMessage> {
  const prompt = toPrompt(...args)
  if (typeof prompt === 'string') throw new Error('Expected a streamed prompt.')
  return prompt
}

/** Every message of `stream`. */
async function collect(stream: AsyncIterable<SDKUserMessage>): Promise<SDKUserMessage[]> {
  const messages: SDKUserMessage[] = []
  for await (const message of stream) messages.push(message)
  return messages
}

describe('user message', () => {
  it('parses a supported base64 image data URL', () => {
    expect(parseImage(png)).toEqual({ mediaType: 'image/png', data: 'iVBORw0KGgo=' })
    expect(parseImage('data:image/webp;base64,AAAA')).toEqual({
      mediaType: 'image/webp',
      data: 'AAAA'
    })
  })

  it('rejects unsupported types, malformed data and images over 5 MB of base64', () => {
    expect(() => parseImage('data:image/svg+xml;base64,AAAA')).toThrow(/Unsupported image/)
    expect(() => parseImage('data:image/png;base64,not base64!')).toThrow(/Unsupported image/)
    expect(() => parseImage('data:image/png;base64,')).toThrow(/Unsupported image/)
    expect(() => parseImage(42)).toThrow(/Unsupported image/)
    expect(() => parseImage(`data:image/png;base64,${'A'.repeat(5 * 1024 * 1024 + 4)}`)).toThrow(
      /too large/
    )
  })

  it('keeps a plain string prompt when there are no images', () => {
    expect(toPrompt('hello', [])).toBe('hello')
    expect(toPrompt('hello', undefined)).toBe('hello')
  })

  it('sends images before the text as one streaming user message', async () => {
    const messages = await collect(streamed('what is this?', [png]))
    expect(messages).toEqual([
      {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' }
            },
            { type: 'text', text: 'what is this?' }
          ]
        }
      }
    ])
  })

  it('keeps the image stream open until the turn is over', async () => {
    let finish!: () => void
    const until = new Promise<void>((resolve) => (finish = resolve))
    const stream = streamed('hi', [png], until)[Symbol.asyncIterator]()
    await stream.next()
    let ended = false
    const rest = stream.next().then((step) => (ended = step.done === true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(ended).toBe(false)
    finish()
    await rest
    expect(ended).toBe(true)
  })

  it('omits the empty text block for an image-only message', async () => {
    const [message] = await collect(streamed('  ', [png]))
    const content = message!.message.content as { type: string }[]
    expect(content.map((block) => block.type)).toEqual(['image'])
  })

  it(`refuses more than ${MAX_IMAGES} images`, () => {
    expect(() => toPrompt('hi', Array<string>(MAX_IMAGES + 1).fill(png))).toThrow(
      /up to 20 images/
    )
  })

  it('says why a list of images cannot be sent, or nothing when it can', () => {
    expect(imagesProblem(undefined)).toBeUndefined()
    expect(imagesProblem([])).toBeUndefined()
    expect(imagesProblem([png, png])).toBeUndefined()
    expect(imagesProblem(png)).toBe('The images must be a list.')
    expect(imagesProblem(Array<string>(MAX_IMAGES + 1).fill(png))).toBe(
      'You can attach up to 20 images per message.'
    )
    expect(imagesProblem([png, 'data:text/plain;base64,AAAA'])).toBe('Image 2: Unsupported image.')
    expect(imagesProblem([`data:image/png;base64,${'A'.repeat(5 * 1024 * 1024 + 4)}`])).toBe(
      'Image 1: Image is too large.'
    )
  })
})
