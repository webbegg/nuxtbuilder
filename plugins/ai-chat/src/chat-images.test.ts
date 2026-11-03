import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const CHAT = 'chat-1'
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const JPEG = 'data:image/jpeg;base64,/9j/4AAQ'

const RESULT = { type: 'result', subtype: 'success', is_error: false, result: 'A cat.' }

/**
 * A fake SDK `query` that reads the first user message of a streamed prompt, as the SDK
 * does, then replies; `seen` gets each turn's prompt (that first message, or the string)
 * and `inputs` the streamed prompts themselves, to check when they close.
 */
function readingQuery() {
  const seen: (string | SDKUserMessage)[] = []
  const inputs: AsyncIterator<SDKUserMessage>[] = []
  const query = vi.fn<AgentQuery>(({ prompt }) =>
    (async function* () {
      if (typeof prompt === 'string') seen.push(prompt)
      else {
        const input = prompt[Symbol.asyncIterator]()
        inputs.push(input)
        seen.push((await input.next()).value as SDKUserMessage)
      }
      yield { type: 'system', subtype: 'init', session_id: 'session-1' } as AgentMessage
      yield RESULT as AgentMessage
    })() as unknown as ReturnType<AgentQuery>
  )
  return { query, seen, inputs }
}

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-images-test-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

async function setup(query: AgentQuery) {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  ctx.secretValues.set('anthropic-api-key', 'sk-ant-api03-test-key-0123456789')
  await createAiChatMain({ query })(ctx)
  const send = (request: unknown) =>
    Promise.resolve().then(() => ctx.handlers.get('plugin:ai-chat:send')!(EVENT, request))
  return { ctx, send }
}

describe('ai-chat image attachments', () => {
  it('sends the images before the text, as one user message, to the agent', async () => {
    const { query, seen } = readingQuery()
    const { send } = await setup(query)

    expect(await send({ chatId: CHAT, prompt: 'What is this?', images: [PNG, JPEG] })).toEqual({
      status: 'completed'
    })

    expect(seen).toEqual([
      {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4AAQ' } },
            { type: 'text', text: 'What is this?' }
          ]
        }
      }
    ])
  })

  it('closes the streamed message once the turn is over', async () => {
    const { query, inputs } = readingQuery()
    const { send } = await setup(query)

    await send({ chatId: CHAT, prompt: 'Hi', images: [PNG] })

    expect(await inputs[0]!.next()).toEqual({ done: true, value: undefined })
  })

  it('sends a message of images only, with no text', async () => {
    const { query, seen } = readingQuery()
    const { send } = await setup(query)

    expect(await send({ chatId: CHAT, prompt: '', images: [PNG] })).toEqual({ status: 'completed' })

    const [message] = seen as SDKUserMessage[]
    expect(message!.message.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } }
    ])
  })

  it('keeps a plain text prompt when no image is attached', async () => {
    const { query, seen } = readingQuery()
    const { send } = await setup(query)

    await send({ chatId: CHAT, prompt: 'Hi', images: [] })

    expect(seen).toEqual(['Hi'])
  })

  it.each([
    ['images that are not a list', PNG, /images must be a list/],
    ['an image of an unsupported type', ['data:image/svg+xml;base64,AAAA'], /Image 1: Unsupported image/],
    ['an image that is not a data URL', ['https://example.com/cat.png'], /Unsupported image/],
    ['an image that is not text', [42], /Unsupported image/],
    ['an image whose data is not base64', ['data:image/png;base64,not base64!'], /Unsupported image/],
    [
      'an image over 5 MB of base64',
      [`data:image/png;base64,${'A'.repeat(5 * 1024 * 1024 + 4)}`],
      /Image 1: Image is too large/
    ],
    ['more than 20 images', Array<string>(21).fill(PNG), /up to 20 images/],
    ['a blank message with no images', [], /message is empty/]
  ])('rejects %s, saying why and starting nothing', async (_name, images, reason) => {
    const { query } = readingQuery()
    const { ctx, send } = await setup(query)

    const error = await send({ chatId: CHAT, prompt: images.length === 0 ? ' ' : 'Hi', images }).catch(
      (cause: unknown) => cause
    )

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/^Plugin "ai-chat" cannot send the message: /)
    expect((error as Error).message).toMatch(reason)
    expect(query).not.toHaveBeenCalled()
    expect(ctx.pushed).toEqual([])
  })
})
