import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const CHAT = 'chat-1'

type QueryParams = Parameters<AgentQuery>[0]

/** The SDK messages of a short reply whose text is `text`, streamed in one block. */
const reply = (text: string, sessionId = 'session-1'): AgentMessage[] => [
  { type: 'system', subtype: 'init', session_id: sessionId } as AgentMessage,
  stream({ type: 'message_start', message: { id: 'msg1' } }),
  stream({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }),
  stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
  stream({ type: 'content_block_stop', index: 0 }),
  { type: 'result', subtype: 'success', is_error: false, result: text }
]

function stream(event: Record<string, unknown>): AgentMessage {
  return { type: 'stream_event', parent_tool_use_id: null, event }
}

/** A fake SDK `query` that yields `messages` for each turn and records what it was given. */
function fakeQuery(messages: (params: QueryParams) => AsyncIterable<AgentMessage>) {
  return vi.fn<AgentQuery>((params) => messages(params) as ReturnType<AgentQuery>)
}

const replying = (text: string) =>
  fakeQuery(async function* () {
    yield* reply(text)
  })

/**
 * A fake `query` whose reply waits for its abort signal, as the SDK's does: it streams one
 * block's start, then rejects once the turn is aborted.
 */
const hanging = () =>
  fakeQuery(async function* (params) {
    yield stream({ type: 'message_start', message: { id: 'msg1' } })
    yield stream({ type: 'content_block_start', index: 0, content_block: { type: 'text' } })
    const signal = params.options.abortController!.signal
    await new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Claude Code process aborted by user')))
    })
  })

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-test-'))
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(dataDirectory, { recursive: true, force: true })
})

/**
 * Registers the main module with `query` against a fake context whose secrets hold the API
 * key `key` (`KEY` unless given; none for `null`).
 */
async function setup(query: AgentQuery, { key = KEY as string | null } = {}) {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  if (key !== null) ctx.secretValues.set('anthropic-api-key', key)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    // As over IPC, a handler that throws gives a rejected call.
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  /** The events pushed for `chatId`, in order, with their timestamps dropped. */
  const events = (chatId = CHAT) =>
    ctx.pushed
      .filter(({ channel }) => channel === 'plugin:ai-chat:event')
      .map(({ data }) => data as { chatId: string; event: Record<string, unknown> })
      .filter((push) => push.chatId === chatId)
      .map(({ event }) => {
        const { at, ...rest } = event
        if (at !== undefined) expect(at).toEqual(expect.any(Number))
        return rest
      })
  const send = (prompt: string, chatId = CHAT) => call('plugin:ai-chat:send', { chatId, prompt })
  return { ctx, call, events, send }
}

describe('ai-chat turns', () => {
  it('streams a reply to the chat on the event channel, in order, and ends it completed', async () => {
    const { send, events } = await setup(replying('Hello!'))

    expect(await send('Hi')).toEqual({ status: 'completed' })

    expect(events()).toEqual([
      { type: 'turn-start' },
      { type: 'item-start', item: { id: 'msg1:0', kind: 'text', text: '' } },
      { type: 'item-delta', id: 'msg1:0', text: 'Hello!' },
      { type: 'item-end', id: 'msg1:0' },
      { type: 'turn-end', status: 'completed' }
    ])
  })

  // The assistant panel sends what the user is looking at (core's useViewContext).
  it("puts the page context a message carries in its turn's system prompt, and none without one", async () => {
    const query = replying('Hello!')
    const { call, send } = await setup(query)

    await call('plugin:ai-chat:send', { chatId: CHAT, prompt: 'What is this?', context: 'The user is on the page "/notes".' })
    await send('And now?')

    const [withContext, without] = query.mock.calls.map(([params]) => params.options.systemPrompt)
    expect(withContext).toMatch(/\nVIEW-[0-9a-f]{32}\nThe user is on the page "\/notes"\.\nVIEW-[0-9a-f]{32}$/)
    expect(without).toBeUndefined()
  })

  // A linked chat has tools: text a page shows, which others may have written, must not steer them.
  it('refuses the page context for a chat linked to a folder, before Claude runs', async () => {
    const query = replying('Hello!')
    const { ctx, call, events } = await setup(query)
    const folder = await mkdtemp(join(tmpdir(), 'ai-chat-context-folder-'))
    try {
      ctx.folderPicks.push(folder)
      await call('plugin:ai-chat:link-folder', CHAT)

      const result = await call('plugin:ai-chat:send', { chatId: CHAT, prompt: 'Hi', context: 'The user is on "/".' })

      expect(result).toEqual({ status: 'error' })
      expect(query).not.toHaveBeenCalled()
      expect(events()).toContainEqual({ type: 'error', text: expect.stringMatching(/no folder/) })
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  })

  it('runs an unlinked chat with no tools, in an empty folder of its own in the data directory', async () => {
    const query = replying('Hello!')
    const { send } = await setup(query)

    await send('Hi')

    expect(query).toHaveBeenCalledOnce()
    const { prompt, options } = query.mock.calls[0]![0]
    expect(prompt).toBe('Hi')
    expect(options.tools).toEqual([])
    // A folder's own Claude settings must not apply, nor the user's.
    expect(options.settingSources).toEqual([])
    expect(options.includePartialMessages).toBe(true)
    expect(options.cwd).toBe(join(dataDirectory, 'chats', CHAT))
    expect(options.cwd).not.toBe(process.cwd())
    expect(await readdir(options.cwd!)).toEqual([])
  })

  it('gives each chat a folder of its own', async () => {
    const query = replying('Hello!')
    const { send } = await setup(query)

    await send('Hi', 'chat-a')
    await send('Hi', 'chat-b')

    const [a, b] = query.mock.calls.map(([params]) => params.options.cwd)
    expect(a).not.toBe(b)
    expect(a?.startsWith(dataDirectory)).toBe(true)
    expect(b?.startsWith(dataDirectory)).toBe(true)
  })

  it("keeps the SDK's local transcripts in the plugin data directory, never ~/.claude", async () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/home/someone/.claude')
    const query = replying('Hello!')
    const { send } = await setup(query)

    await send('Hi')

    const { env } = query.mock.calls[0]![0].options
    expect(env?.CLAUDE_CONFIG_DIR).toBe(join(dataDirectory, 'claude'))
    expect(await readdir(env!.CLAUDE_CONFIG_DIR!)).toEqual([])
  })

  it("passes the user's key as ANTHROPIC_API_KEY, stripping host Claude Code variables", async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-api03-someone-elses-key')
    vi.stubEnv('CLAUDECODE', '1')
    vi.stubEnv('CLAUDE_CODE_SESSION_ID', 'host-session')
    vi.stubEnv('CLAUDE_CODE_ENTRYPOINT', 'cli')
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'host-oauth-token')
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'host-auth-token')
    vi.stubEnv('AI_CHAT_TEST_VARIABLE', 'kept')
    const query = replying('Hello!')
    const { send } = await setup(query)

    await send('Hi')

    const { env } = query.mock.calls[0]![0].options
    expect(env?.ANTHROPIC_API_KEY).toBe(KEY)
    expect(env?.AI_CHAT_TEST_VARIABLE).toBe('kept')
    for (const name of [
      'CLAUDECODE',
      'CLAUDE_CODE_SESSION_ID',
      'CLAUDE_CODE_ENTRYPOINT',
      'CLAUDE_CODE_OAUTH_TOKEN',
      'ANTHROPIC_AUTH_TOKEN'
    ]) {
      expect(env, name).not.toHaveProperty(name)
    }
  })

  it("runs the turn on the user's Claude Code login when no key is set", async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-api03-someone-elses-key')
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/home/someone/.claude')
    vi.stubEnv('CLAUDE_CODE_OAUTH_TOKEN', 'user-oauth-token')
    vi.stubEnv('CLAUDECODE', '1')
    vi.stubEnv('CLAUDE_CODE_SESSION_ID', 'host-session')
    vi.stubEnv('AI_CHAT_TEST_VARIABLE', 'kept')
    const query = replying('Hello!')
    const { send, events } = await setup(query, { key: null })

    expect(await send('Hi')).toEqual({ status: 'completed' })

    expect(query).toHaveBeenCalledOnce()
    const { env } = query.mock.calls[0]![0].options
    // An API key would take precedence over the login, so none is passed.
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY')
    // The login lives in Claude Code's own config folder.
    expect(env?.CLAUDE_CONFIG_DIR).toBe('/home/someone/.claude')
    expect(env?.CLAUDE_CODE_OAUTH_TOKEN).toBe('user-oauth-token')
    expect(env?.AI_CHAT_TEST_VARIABLE).toBe('kept')
    expect(env).not.toHaveProperty('CLAUDECODE')
    expect(env).not.toHaveProperty('CLAUDE_CODE_SESSION_ID')
    expect(events()).toContainEqual({ type: 'turn-end', status: 'completed' })
  })

  it("passes no empty CLAUDE_CONFIG_DIR on the login, so the agent uses ~/.claude like a chat's delete", async () => {
    // The agent reads an empty one as a folder relative to the chat's working folder.
    vi.stubEnv('CLAUDE_CONFIG_DIR', '')
    const query = replying('Hello!')
    const { send } = await setup(query, { key: null })

    expect(await send('Hi')).toEqual({ status: 'completed' })

    expect(query.mock.calls[0]![0].options.env).not.toHaveProperty('CLAUDE_CONFIG_DIR')
  })

  it('stops a running turn, which ends as stopped without an error', async () => {
    const { send, call, events } = await setup(hanging())
    const turn = send('Write a long story')
    await vi.waitFor(() =>
      expect(events()).toContainEqual(expect.objectContaining({ type: 'item-start' }))
    )

    expect(await call('plugin:ai-chat:stop', CHAT)).toBeUndefined()

    expect(await turn).toEqual({ status: 'stopped' })
    expect(events()).toEqual([
      { type: 'turn-start' },
      { type: 'item-start', item: { id: 'msg1:0', kind: 'text', text: '' } },
      { type: 'turn-end', status: 'stopped' }
    ])
  })

  it('stops only the chat it is given', async () => {
    const { send, call, events } = await setup(hanging())
    const first = send('Hi', 'chat-a')
    const second = send('Hi', 'chat-b')
    await vi.waitFor(() => expect(events('chat-b')).toHaveLength(2))

    await call('plugin:ai-chat:stop', 'chat-a')
    expect(await first).toEqual({ status: 'stopped' })
    expect(events('chat-b').at(-1)).toEqual(expect.objectContaining({ type: 'item-start' }))

    await call('plugin:ai-chat:stop', 'chat-b')
    expect(await second).toEqual({ status: 'stopped' })
  })

  it('does nothing when the chat has no running turn', async () => {
    const { ctx, call } = await setup(replying('Hello!'))

    expect(await call('plugin:ai-chat:stop', CHAT)).toBeUndefined()
    expect(ctx.pushed).toEqual([])
  })

  it('ends the turn as an error, saying why, when the agent fails', async () => {
    const query = fakeQuery(async function* () {
      yield* []
      throw new Error('Claude Code process exited with code 1')
    })
    const { send, events } = await setup(query)

    expect(await send('Hi')).toEqual({ status: 'error' })

    expect(events()).toEqual([
      { type: 'turn-start' },
      { type: 'error', text: 'Claude Code process exited with code 1' },
      { type: 'turn-end', status: 'error' }
    ])
  })

  it('ends the turn as an error when the agent reports a failed result', async () => {
    const query = fakeQuery(async function* () {
      yield { type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key' }
    })
    const { send, events } = await setup(query)

    expect(await send('Hi')).toEqual({ status: 'error' })
    expect(events()).toContainEqual({ type: 'error', text: 'Invalid API key' })
  })

  it('says once why the turn failed, when the agent exits after reporting a failed result', async () => {
    const query = fakeQuery(async function* () {
      yield { type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key' }
      throw new Error('Claude Code process exited with code 1')
    })
    const { send, events } = await setup(query)

    expect(await send('Hi')).toEqual({ status: 'error' })
    expect(events()).toEqual([
      { type: 'turn-start' },
      { type: 'error', text: 'Invalid API key' },
      { type: 'turn-end', status: 'error' }
    ])
  })

  it('never pushes the key, even when an agent error repeats it', async () => {
    const query = fakeQuery(async function* () {
      yield { type: 'result', subtype: 'success', is_error: true, result: `Rejected key ${KEY}` }
      throw new Error(`401 invalid x-api-key: ${KEY}`)
    })
    const { ctx, send } = await setup(query)

    const result = await send('Hi')

    expect(JSON.stringify(result)).not.toContain(KEY)
    expect(ctx.pushed.length).toBeGreaterThan(0)
    for (const { data } of ctx.pushed) expect(JSON.stringify(data)).not.toContain(KEY)
  })

  it('refuses a second message while the chat is still replying', async () => {
    const query = hanging()
    const { send, call } = await setup(query)
    const turn = send('Hi')
    await vi.waitFor(() => expect(query).toHaveBeenCalledOnce())

    await expect(send('Hi again')).rejects.toThrow(/already running/)

    await call('plugin:ai-chat:stop', CHAT)
    expect(await turn).toEqual({ status: 'stopped' })
    expect(query).toHaveBeenCalledOnce()
  })

  it('resumes the agent session in the next turn of the same chat only', async () => {
    const query = fakeQuery(async function* () {
      yield* reply('Hello!', 'session-1')
    })
    const { send } = await setup(query)

    await send('Hi')
    await send('And then?')
    await send('Hi', 'chat-2')

    const resumed = query.mock.calls.map(([params]) => params.options.resume)
    expect(resumed).toEqual([undefined, 'session-1', undefined])
  })

  it('stops every running turn when the app stops', async () => {
    const { ctx, send } = await setup(hanging())
    const turns = [send('Hi', 'chat-a'), send('Hi', 'chat-b')]
    await vi.waitFor(() => expect(ctx.pushed).toHaveLength(4))

    for (const hook of ctx.hooks.stop) await hook()

    expect(await Promise.all(turns)).toEqual([{ status: 'stopped' }, { status: 'stopped' }])
  })

  it.each([
    ['no request', []],
    ['a request that is not an object', ['Hi']],
    ['a missing chat id', [{ prompt: 'Hi' }]],
    ['a chat id that is a path', [{ chatId: '../outside', prompt: 'Hi' }]],
    ['an empty chat id', [{ chatId: '', prompt: 'Hi' }]],
    ['an oversized chat id', [{ chatId: 'x'.repeat(65), prompt: 'Hi' }]],
    ['a prompt that is not text', [{ chatId: CHAT, prompt: 42 }]],
    ['a blank prompt', [{ chatId: CHAT, prompt: ' \n ' }]],
    ['an oversized prompt', [{ chatId: CHAT, prompt: 'x'.repeat(100_001) }]]
  ])('rejects sending %s, starting nothing', async (_name, args) => {
    const query = replying('Hello!')
    const { ctx, call } = await setup(query)

    await expect(call('plugin:ai-chat:send', ...args)).rejects.toThrow(/ai-chat/)

    expect(query).not.toHaveBeenCalled()
    expect(ctx.pushed).toEqual([])
  })

  it.each([
    ['no chat id', []],
    ['a chat id that is a path', ['../outside']],
    ['a chat id that is not text', [{ chatId: CHAT }]]
  ])('rejects stopping %s', async (_name, args) => {
    const { call } = await setup(replying('Hello!'))
    await expect(call('plugin:ai-chat:stop', ...args)).rejects.toThrow(/ai-chat/)
  })

  it("ends the turn as an error, starting no agent, when the chat's folder can't be made", async () => {
    // A file where the chats' folder should be.
    await writeFile(join(dataDirectory, 'chats'), '')
    const query = replying('Hello!')
    const { send, events } = await setup(query)

    expect(await send('Hi')).toEqual({ status: 'error' })

    expect(query).not.toHaveBeenCalled()
    expect(events()).toEqual([
      { type: 'turn-start' },
      { type: 'error', text: expect.any(String) },
      { type: 'turn-end', status: 'error' }
    ])
  })
})

