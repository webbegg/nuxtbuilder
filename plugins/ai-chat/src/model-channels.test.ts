import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelInfo } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import { LISTING_TIMEOUT_MS } from './model-catalog'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'

const SDK_MODELS: ModelInfo[] = [
  {
    value: 'default',
    displayName: 'Default (recommended)',
    description: 'Opus 5.5 · Best for everyday, complex tasks',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
    supportsAdaptiveThinking: true
  },
  {
    value: 'claude-haiku-4-5-20251001',
    displayName: 'Haiku 4.5',
    description: 'Fastest for quick answers'
  }
]

const LISTED = [
  {
    value: 'default',
    name: 'Default (recommended)',
    description: 'Opus 5.5 · Best for everyday, complex tasks',
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    adaptiveThinking: true
  },
  {
    value: 'claude-haiku-4-5-20251001',
    name: 'Haiku 4.5',
    description: 'Fastest for quick answers',
    efforts: [],
    adaptiveThinking: false
  }
]

type QueryParams = Parameters<AgentQuery>[0]

/**
 * A fake SDK `query`. A session given a text prompt runs a turn that replies `Hello!`; any
 * session lists the models `supportedModels` answers (`SDK_MODELS` unless replaced).
 */
function fakeQuery(supportedModels: () => Promise<ModelInfo[]> = async () => SDK_MODELS) {
  return vi.fn((params: QueryParams) => {
    async function* turn() {
      if (typeof params.prompt !== 'string') return
      yield { type: 'system', subtype: 'init', session_id: 'session-1' }
      yield { type: 'result', subtype: 'success', is_error: false, result: 'Hello!' }
    }
    return Object.assign(turn(), { supportedModels }) as unknown as ReturnType<AgentQuery>
  })
}

/** The calls of `query` that listed models, not ran a turn. */
const listings = (query: ReturnType<typeof fakeQuery>) =>
  query.mock.calls.filter(([params]) => typeof params.prompt !== 'string')

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-models-test-'))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(dataDirectory, { recursive: true, force: true })
})

/**
 * Registers the main module with `query` against a fake context with the API key `KEY`
 * (none for `null`) and the plugin storage `storedValues`.
 */
async function setup(
  query: ReturnType<typeof fakeQuery>,
  { key = KEY as string | null, storedValues = new Map<string, unknown>() } = {}
) {
  const ctx = fakeDesktopMainContext({ dataDirectory }, { storedValues })
  if (key !== null) ctx.secretValues.set('anthropic-api-key', key)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  return { ctx, call }
}

describe('ai-chat models', () => {
  it('lists the models and efforts the SDK offers, from a session that sends no message', async () => {
    const query = fakeQuery()
    const { call } = await setup(query)

    expect(await call('plugin:ai-chat:models')).toEqual(LISTED)

    const [[{ prompt, options }]] = listings(query) as [[QueryParams]]
    expect(typeof prompt).not.toBe('string')
    expect(options.env?.ANTHROPIC_API_KEY).toBe(KEY)
    expect(options.settingSources).toEqual([])
    expect(options.tools).toEqual([])
    expect(options.cwd?.startsWith(dataDirectory)).toBe(true)
    // The listing session is closed once it has answered.
    expect(options.abortController?.signal.aborted).toBe(true)
  })

  it('lists the models once, then answers the same list', async () => {
    const query = fakeQuery()
    const { call } = await setup(query)

    await call('plugin:ai-chat:models')
    expect(await call('plugin:ai-chat:models')).toEqual(LISTED)

    expect(listings(query)).toHaveLength(1)
  })

  it('lists them again after a failed listing', async () => {
    const supportedModels = vi
      .fn<() => Promise<ModelInfo[]>>()
      .mockRejectedValueOnce(new Error('Claude Code process exited with code 1'))
      .mockResolvedValue(SDK_MODELS)
    const { call } = await setup(fakeQuery(supportedModels))

    await expect(call('plugin:ai-chat:models')).rejects.toThrow(/exited with code 1/)
    expect(await call('plugin:ai-chat:models')).toEqual(LISTED)
  })

  it('gives up on a listing that hangs, and lists them again on the next request', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const supportedModels = vi
        .fn<() => Promise<ModelInfo[]>>()
        .mockReturnValueOnce(new Promise<never>(() => {}))
        .mockResolvedValue(SDK_MODELS)
      const query = fakeQuery(supportedModels)
      const { call } = await setup(query)

      const hanging = call('plugin:ai-chat:models')
      const outcome = expect(hanging).rejects.toThrow(/did not answer/)
      await vi.waitFor(() => expect(supportedModels).toHaveBeenCalledTimes(1))
      await vi.advanceTimersByTimeAsync(LISTING_TIMEOUT_MS)
      await outcome

      // The hanging session is closed.
      expect(listings(query)[0]?.[0].options.abortController?.signal.aborted).toBe(true)
      expect(await call('plugin:ai-chat:models')).toEqual(LISTED)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lists them again with a new API key', async () => {
    const query = fakeQuery()
    const { call } = await setup(query)
    await call('plugin:ai-chat:models')

    await call('plugin:ai-chat:set-api-key', 'sk-ant-api03-other-key')
    await call('plugin:ai-chat:models')

    expect(listings(query).map(([params]) => params.options.env?.ANTHROPIC_API_KEY)).toEqual([
      KEY,
      'sk-ant-api03-other-key'
    ])
  })

  it("lists the models with the user's Claude Code login when no key is set", async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-api03-someone-elses-key')
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/home/someone/.claude')
    const query = fakeQuery()
    const { call } = await setup(query, { key: null })

    expect(await call('plugin:ai-chat:models')).toEqual(LISTED)

    const [[{ options }]] = listings(query) as [[QueryParams]]
    const { env } = options
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
    expect(env?.CLAUDE_CONFIG_DIR).toBe('/home/someone/.claude')
  })

  it('never repeats the API key in a listing error', async () => {
    const { call } = await setup(
      fakeQuery(async () => {
        throw new Error(`invalid x-api-key: ${KEY}`)
      })
    )

    const error = (await call('plugin:ai-chat:models').catch((cause: unknown) => cause)) as Error

    expect(error).toBeInstanceOf(Error)
    expect(error.message).toContain('invalid x-api-key')
    expect(error.message).not.toContain(KEY)
  })
})

describe('ai-chat model settings', () => {
  it('picks the first model and lets it decide the effort when nothing is saved', async () => {
    const { call } = await setup(fakeQuery())

    expect(await call('plugin:ai-chat:model-settings')).toEqual({ model: 'default', effort: null })
  })

  it("saves a pick in the plugin's storage and restores it on the next start", async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(fakeQuery(), { storedValues })

    expect(
      await first.call('plugin:ai-chat:set-model-settings', { model: 'default', effort: 'xhigh' })
    ).toEqual({ model: 'default', effort: 'xhigh' })

    expect([...storedValues.values()]).toEqual([{ model: 'default', effort: 'xhigh' }])
    const { call } = await setup(fakeQuery(), { storedValues })
    expect(await call('plugin:ai-chat:model-settings')).toEqual({ model: 'default', effort: 'xhigh' })
  })

  it('restores a saved pick the models no longer offer as the first model', async () => {
    const storedValues = new Map<string, unknown>([
      ['model-settings', { model: 'claude-gone', effort: 'max' }]
    ])
    const { call } = await setup(fakeQuery(), { storedValues })

    expect(await call('plugin:ai-chat:model-settings')).toEqual({ model: 'default', effort: 'max' })
  })

  it.each([
    ['an unlisted model', { model: '--evil', effort: null }, /model is not available/],
    ['an unlisted effort', { model: 'default', effort: 'turbo' }, /effort level is not available/],
    [
      'an effort the model lacks',
      { model: 'claude-haiku-4-5-20251001', effort: 'high' },
      /effort level is not available/
    ],
    ['no settings', undefined, /must be an object/]
  ])('refuses to save %s, keeping the saved pick', async (_name, value, problem) => {
    const storedValues = new Map<string, unknown>([
      ['model-settings', { model: 'default', effort: 'low' }]
    ])
    const { call } = await setup(fakeQuery(), { storedValues })

    await expect(call('plugin:ai-chat:set-model-settings', value)).rejects.toThrow(problem)

    expect(storedValues.get('model-settings')).toEqual({ model: 'default', effort: 'low' })
  })
})

describe('ai-chat turns with a model pick', () => {
  const send = (call: Awaited<ReturnType<typeof setup>>['call'], settings: unknown) =>
    call('plugin:ai-chat:send', { chatId: 'chat-1', prompt: 'Hi', settings })

  /** The options of the turn `query` ran. */
  const turnOptions = (query: ReturnType<typeof fakeQuery>) =>
    query.mock.calls.filter(([params]) => typeof params.prompt === 'string').at(-1)![0].options

  it('runs the turn with the picked model and effort, with adaptive thinking it supports', async () => {
    const query = fakeQuery()
    const { call } = await setup(query)

    expect(await send(call, { model: 'default', effort: 'xhigh' })).toEqual({ status: 'completed' })

    expect(turnOptions(query)).toMatchObject({
      model: 'default',
      effort: 'xhigh',
      thinking: { type: 'adaptive', display: 'summarized' }
    })
  })

  it('sends no effort when the model decides it, and no thinking a model cannot use', async () => {
    const query = fakeQuery()
    const { call } = await setup(query)

    await send(call, { model: 'claude-haiku-4-5-20251001', effort: null })

    const options = turnOptions(query)
    expect(options.model).toBe('claude-haiku-4-5-20251001')
    expect(options).not.toHaveProperty('effort')
    expect(options).not.toHaveProperty('thinking')
  })

  const HAIKU_55: ModelInfo = {
    value: 'haiku',
    displayName: 'Haiku 5.5',
    description: 'Fastest for quick answers',
    supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
    supportsAdaptiveThinking: true
  }
  const ADAPTIVE = { type: 'adaptive', display: 'summarized' }

  it('runs a turn with no pick, and an ask, on Haiku at medium effort when it is listed', async () => {
    const query = fakeQuery(async () => [...SDK_MODELS, HAIKU_55])
    const { call } = await setup(query)

    await send(call, undefined)
    expect(turnOptions(query)).toMatchObject({ model: 'haiku', effort: 'medium', thinking: ADAPTIVE })

    await call('plugin:ai-chat:ask', { system: 's', prompt: 'p', schema: { type: 'object' } })
    expect(turnOptions(query)).toMatchObject({
      model: 'haiku',
      effort: 'medium',
      thinking: ADAPTIVE,
      outputFormat: { type: 'json_schema', schema: { type: 'object' } }
    })
  })


  it.each([
    ['an unlisted model', { model: '--evil', effort: null }, /model is not available/],
    ['an unlisted effort', { model: 'default', effort: 'turbo' }, /effort level is not available/]
  ])('refuses a turn with %s, running nothing', async (_name, settings, problem) => {
    const query = fakeQuery()
    const { ctx, call } = await setup(query)

    await expect(send(call, settings)).rejects.toThrow(problem)

    expect(query.mock.calls.filter(([params]) => typeof params.prompt === 'string')).toHaveLength(0)
    expect(ctx.pushed).toEqual([])
  })
})
