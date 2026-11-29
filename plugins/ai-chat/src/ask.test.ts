import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'
import { askRequestProblem } from './ask'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const ASK = 'plugin:ai-chat:ask'

type QueryParams = Parameters<AgentQuery>[0]

/** The SDK messages of a successful answer `text`, with `structured` output if given. */
const answer = (text: string, structured?: unknown, sessionId = 'session-1'): AgentMessage[] => [
  { type: 'system', subtype: 'init', session_id: sessionId } as AgentMessage,
  {
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: text,
    session_id: sessionId,
    ...(structured === undefined ? {} : { structured_output: structured })
  } as AgentMessage
]

function fakeQuery(messages: (params: QueryParams) => AgentMessage[]) {
  return vi.fn<AgentQuery>(
    (params) =>
      (async function* () {
        yield* messages(params)
      })() as unknown as ReturnType<AgentQuery>
  )
}

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-ask-test-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

async function setup(query: AgentQuery, { key = KEY as string | null } = {}) {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  if (key !== null) ctx.secretValues.set('anthropic-api-key', key)
  await createAiChatMain({ query })(ctx)
  const ask = (request: unknown) => {
    const handler = ctx.handlers.get(ASK)
    if (!handler) throw new Error(`no handler on ${ASK}`)
    return Promise.resolve().then(() => handler(EVENT, request))
  }
  return { ctx, ask }
}

describe('ai-chat ask', () => {
  it('runs one answer with the given system prompt, no tools and no settings, in its own folder', async () => {
    const query = fakeQuery(() => answer('Your day is quiet.'))
    const { ask } = await setup(query)

    expect(await ask({ system: 'You brief the user.', prompt: 'Brief me' })).toEqual({
      text: 'Your day is quiet.',
      session: 'session-1'
    })

    const { prompt, options } = query.mock.calls[0]![0]
    expect(prompt).toBe('Brief me')
    expect(options.systemPrompt).toBe('You brief the user.')
    expect(options.tools).toEqual([])
    expect(options.settingSources).toEqual([])
    expect(options.cwd).toBe(join(dataDirectory, 'ask'))
    expect((await stat(options.cwd!)).isDirectory()).toBe(true)
    expect(options.env?.ANTHROPIC_API_KEY).toBe(KEY)
    expect(options.resume).toBeUndefined()
    expect(options.outputFormat).toBeUndefined()
  })

  it('answers with Haiku 5.5 at medium effort, to keep one-off answers cheap', async () => {
    const query = fakeQuery(() => answer('ok'))
    const { ask } = await setup(query)

    await ask({ system: 's', prompt: 'p' })

    const { options } = query.mock.calls[0]![0]
    expect(options.model).toBe('haiku')
    expect(options.effort).toBe('medium')
  })

  it('signs in with the Claude Code login when no API key is set', async () => {
    const query = fakeQuery(() => answer('ok'))
    const { ask } = await setup(query, { key: null })

    await ask({ system: 's', prompt: 'p' })

    expect(query.mock.calls[0]![0].options.env?.ANTHROPIC_API_KEY).toBeUndefined()
  })

  it('asks for output matching a JSON schema and answers it', async () => {
    const schema = { type: 'object', properties: { summary: { type: 'string' } } }
    const query = fakeQuery(() => answer('{"summary":"x"}', { summary: 'x' }))
    const { ask } = await setup(query)

    expect(await ask({ system: 's', prompt: 'p', schema })).toEqual({
      text: '{"summary":"x"}',
      session: 'session-1',
      structured: { summary: 'x' }
    })
    expect(query.mock.calls[0]![0].options.outputFormat).toEqual({ type: 'json_schema', schema })
  })

  it('resumes the given session, so a follow-up keeps the context', async () => {
    const query = fakeQuery(() => answer('Sure.', undefined, 'session-2'))
    const { ask } = await setup(query)

    expect(await ask({ system: 's', prompt: 'And tomorrow?', session: 'session-1' })).toEqual({
      text: 'Sure.',
      session: 'session-2'
    })
    expect(query.mock.calls[0]![0].options.resume).toBe('session-1')
  })

  it('rejects with the reason when the answer fails, without the key', async () => {
    const query = fakeQuery(() => [
      { type: 'system', subtype: 'init', session_id: 'session-1' } as AgentMessage,
      {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: [`Invalid API key ${KEY}`],
        session_id: 'session-1'
      } as unknown as AgentMessage
    ])
    const { ask } = await setup(query)

    const failure = await ask({ system: 's', prompt: 'p' }).catch((error: Error) => error)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).not.toContain(KEY)
  })

  it('explains a failure once, without wrapping the explanation in itself', async () => {
    const query = fakeQuery(() => [
      { type: 'system', subtype: 'init', session_id: 'session-1' } as AgentMessage,
      // The agent tags the refused request, as it does for a refused login.
      { type: 'assistant', parent_tool_use_id: null, error: 'authentication_failed', message: { content: [] } } as unknown as AgentMessage,
      {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['Invalid API key · Please run /login'],
        session_id: 'session-1'
      } as unknown as AgentMessage
    ])
    const { ask } = await setup(query, { key: null })

    const { message } = (await ask({ system: 's', prompt: 'p' }).catch((error: Error) => error)) as Error
    const opening = message.slice(0, 20)
    expect(message.split(opening)).toHaveLength(2)
  })

  describe('answer deadline', () => {
    /** A fake `query` that never answers, and rejects only once its answer is aborted. */
    const hangingAnswer = () => {
      let started!: () => void
      const running = new Promise<void>((resolve) => (started = resolve))
      const query = vi.fn<AgentQuery>(
        (params) =>
          (async function* () {
            started()
            await new Promise((_resolve, reject) => {
              params.options.abortController!.signal.addEventListener('abort', () =>
                reject(new Error('Claude Code process aborted by user'))
              )
            })
            yield* []
          })() as unknown as ReturnType<AgentQuery>
      )
      return { query, running }
    }

    afterEach(() => {
      vi.useRealTimers()
    })

    it('gives up after 3 minutes, aborting the agent and saying Claude took too long', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { query, running } = hangingAnswer()
      const { ask } = await setup(query)

      const answering = ask({ system: 's', prompt: 'p' }).catch((error: Error) => error)
      // Not `vi.waitFor`: with fake timers it advances them.
      await running
      const { signal } = query.mock.calls[0]![0].options.abortController!

      await vi.advanceTimersByTimeAsync(179_999)
      expect(signal.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)

      expect(signal.aborted).toBe(true)
      expect(await answering).toEqual(new Error('Claude took too long to answer. Try again.'))
    })

    it('does not time out an answer that arrives in time, and leaves no timer behind', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { ask } = await setup(fakeQuery(() => answer('Done.')))

      expect(await ask({ system: 's', prompt: 'p' })).toEqual({ text: 'Done.', session: 'session-1' })

      expect(vi.getTimerCount()).toBe(0)
    })

    it('still says the answer was stopped when the app stops it before the deadline', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { query, running } = hangingAnswer()
      const { ask } = await setup(query)

      const answering = ask({ system: 's', prompt: 'p' }).catch((error: Error) => error)
      // Not `vi.waitFor`: with fake timers it advances them.
      await running
      query.mock.calls[0]![0].options.abortController!.abort()

      expect(await answering).toEqual(new Error('The answer was stopped.'))
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('refuses an invalid request before running anything', async () => {
    const query = fakeQuery(() => answer('ok'))
    const { ask } = await setup(query)

    await expect(ask({ system: 's', prompt: '' })).rejects.toThrow('Plugin "ai-chat" cannot answer')
    expect(query).not.toHaveBeenCalled()
  })
})

describe('askRequestProblem', () => {
  it('accepts a system prompt and a prompt, with an optional session and schema', () => {
    expect(askRequestProblem({ system: 's', prompt: 'p' })).toBeUndefined()
    expect(askRequestProblem({ system: 's', prompt: 'p', session: 'a-1', schema: {} })).toBeUndefined()
  })

  it.each([
    [null, 'The request must be an object.'],
    [{ prompt: 'p' }, 'The system prompt must be text.'],
    [{ system: 's', prompt: ' ' }, 'The prompt is empty.'],
    [{ system: 's', prompt: 'x'.repeat(200_001) }, 'The prompt is too long (at most 200000 characters).'],
    [{ system: 's', prompt: 'p', session: '../x' }, 'The session id is invalid.'],
    [{ system: 's', prompt: 'p', schema: [] }, 'The schema must be an object.']
  ])('refuses %j', (request, problem) => {
    expect(askRequestProblem(request)).toBe(problem)
  })
})
