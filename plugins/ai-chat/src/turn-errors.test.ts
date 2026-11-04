import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const CHAT = 'chat-1'

/** A fake SDK `query` whose turn yields `messages`, then throws `thrown` if given. */
function failing(messages: Record<string, unknown>[], thrown?: Error) {
  return vi.fn<AgentQuery>(() => {
    async function* turn() {
      yield* messages
      if (thrown) throw thrown
    }
    return turn() as unknown as ReturnType<AgentQuery>
  })
}

/**
 * The messages the agent sends when the API refuses a request: the CLI's synthetic
 * assistant message, tagged with the failure's `kind`, then a failed result.
 */
const apiFailure = (kind: string, text: string) => [
  { type: 'system', subtype: 'init', session_id: 'session-1' },
  {
    type: 'assistant',
    parent_tool_use_id: null,
    error: kind,
    message: { id: 'msg1', content: [{ type: 'text', text }] }
  },
  { type: 'result', subtype: 'success', is_error: true, result: text }
]

/** An `api_retry` message the agent sends before it retries a failed request. */
const retry = (status: number | null, kind = 'unknown') => ({
  type: 'system',
  subtype: 'api_retry',
  attempt: 1,
  max_retries: 10,
  retry_delay_ms: 500,
  error_status: status,
  error: kind
})

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-errors-test-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

/** Sends `Hi` in a chat run by `query`; resolves with the answer and the pushed events. */
/** Sends a message with `query`, signed in with `key` (the Claude Code login for `null`). */
async function sendWith(query: AgentQuery, key: string | null = KEY) {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  if (key !== null) ctx.secretValues.set('anthropic-api-key', key)
  await createAiChatMain({ query })(ctx)
  const answer = await ctx.handlers.get('plugin:ai-chat:send')!(EVENT, { chatId: CHAT, prompt: 'Hi' })
  const events = ctx.pushed
    .map(({ data }) => (data as { event: Record<string, unknown> }).event)
    .map((event) => {
      const { at, ...rest } = event
      expect(at).toEqual(event.type === 'error' ? undefined : expect.any(Number))
      return rest
    })
  return { answer, events }
}

describe('ai-chat turn errors', () => {
  it.each([
    [
      'a bad key',
      'authentication_failed',
      'Invalid API key · Fix external API key',
      'Anthropic refused the API key. Check it in Settings → General. (Invalid API key · Fix external API key)'
    ],
    [
      'a rate limit',
      'rate_limit',
      'API Error: Request rejected (429)',
      "Anthropic's rate limit was reached. Wait a moment, then try again. (API Error: Request rejected (429))"
    ],
    [
      'an account without credit',
      'billing_error',
      'Credit balance is too low',
      'The Anthropic account of this API key has no credit left. Check its billing in the Anthropic Console. (Credit balance is too low)'
    ],
    [
      'an overloaded API',
      'overloaded',
      'API Error: 529 Overloaded',
      "Anthropic's API is overloaded. Try again in a moment. (API Error: 529 Overloaded)"
    ],
    [
      'a model the key cannot use',
      'model_not_found',
      'API Error: 404 model: claude-x',
      'The picked model is not available to this API key. Pick another one. (API Error: 404 model: claude-x)'
    ],
    [
      'a failing API',
      'server_error',
      'API Error: 500 Internal server error',
      "Anthropic's API failed. Try again in a moment. (API Error: 500 Internal server error)"
    ]
  ])('shows why the turn failed on %s, and ends it as an error', async (_name, kind, text, shown) => {
    const { answer, events } = await sendWith(failing(apiFailure(kind, text)))

    expect(answer).toEqual({ status: 'error' })
    expect(events).toEqual([
      { type: 'turn-start' },
      { type: 'error', text: shown },
      { type: 'turn-end', status: 'error' }
    ])
  })

  it.each([
    [
      'a refused login',
      'authentication_failed',
      'Not logged in · Please run /login',
      "Claude Code's login was refused. Sign in with `claude` in a terminal, or add an API key in Settings → General. (Not logged in · Please run /login)"
    ],
    [
      'an account with no usage left',
      'billing_error',
      'Credit balance is too low',
      'Your Claude account has no usage left. Check it on claude.ai, or add an API key in Settings → General. (Credit balance is too low)'
    ],
    [
      'a model the account cannot use',
      'model_not_found',
      'API Error: 404 model: claude-x',
      'The picked model is not available to your Claude account. Pick another one. (API Error: 404 model: claude-x)'
    ],
    [
      'a rate limit',
      'rate_limit',
      'API Error: Request rejected (429)',
      "Anthropic's rate limit was reached. Wait a moment, then try again. (API Error: Request rejected (429))"
    ]
  ])('shows why a turn on the Claude Code login failed on %s', async (_name, kind, text, shown) => {
    const { answer, events } = await sendWith(failing(apiFailure(kind, text)), null)

    expect(answer).toEqual({ status: 'error' })
    expect(events).toEqual([
      { type: 'turn-start' },
      { type: 'error', text: shown },
      { type: 'turn-end', status: 'error' }
    ])
  })

  it('shows a network failure when the API could not be reached after its retries', async () => {
    const { answer, events } = await sendWith(
      failing([retry(null), retry(null), ...apiFailure('unknown', 'API Error: Connection error.')])
    )

    expect(answer).toEqual({ status: 'error' })
    expect(events).toEqual([
      { type: 'turn-start' },
      {
        type: 'error',
        text: "Could not reach Anthropic's API. Check the internet connection, then try again. (API Error: Connection error.)"
      },
      { type: 'turn-end', status: 'error' }
    ])
  })

  it('shows a network failure when the agent itself cannot connect', async () => {
    const { answer, events } = await sendWith(
      failing([], new Error('getaddrinfo ENOTFOUND api.anthropic.com'))
    )

    expect(answer).toEqual({ status: 'error' })
    expect(events).toEqual([
      { type: 'turn-start' },
      {
        type: 'error',
        text: "Could not reach Anthropic's API. Check the internet connection, then try again. (getaddrinfo ENOTFOUND api.anthropic.com)"
      },
      { type: 'turn-end', status: 'error' }
    ])
  })

  it('names a rate limit the retries ran into, when the last message does not', async () => {
    const { events } = await sendWith(
      failing([retry(429, 'rate_limit'), ...apiFailure('unknown', 'API Error: Request rejected (429)')])
    )

    expect(events).toContainEqual({
      type: 'error',
      text: "Anthropic's rate limit was reached. Wait a moment, then try again. (API Error: Request rejected (429))"
    })
  })

  it('shows any other failure as the agent reported it', async () => {
    const { events } = await sendWith(
      failing([{ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom'] }])
    )

    expect(events).toContainEqual({ type: 'error', text: 'boom' })
  })

  it('never shows the API key in an error', async () => {
    const detail = `Invalid API key: ${KEY}`
    const { events } = await sendWith(failing(apiFailure('authentication_failed', detail)))

    expect(JSON.stringify(events)).not.toContain(KEY)
    expect(events).toContainEqual({
      type: 'error',
      text: 'Anthropic refused the API key. Check it in Settings → General. (Invalid API key: [redacted])'
    })
  })
})
