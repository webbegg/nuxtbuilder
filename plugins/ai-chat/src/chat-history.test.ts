import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const SESSION_A = '3f0c3a8e-0000-4000-8000-00000000000a'
const SESSION_B = '3f0c3a8e-0000-4000-8000-00000000000b'

type QueryParams = Parameters<AgentQuery>[0]

function stream(event: Record<string, unknown>): AgentMessage {
  return { type: 'stream_event', parent_tool_use_id: null, event }
}

/**
 * A fake SDK `query` that answers each prompt with `answer(prompt)` in session `sessionId`
 * and, like the SDK, mirrors the turn's transcript lines to `options.sessionStore`. Before the
 * reply, it awaits `gate` when given, so a test can hold turns open.
 */
function agent(
  sessionId: string,
  answer: (prompt: string) => string = (prompt) => `Re: ${prompt}`,
  gate?: () => Promise<void>
) {
  let line = 0
  return vi.fn<AgentQuery>(({ prompt, options }: QueryParams) =>
    (async function* () {
      yield { type: 'system', subtype: 'init', session_id: sessionId } as AgentMessage
      await gate?.()
      // These tests send text only: a message with images arrives as a stream.
      const said = typeof prompt === 'string' ? prompt : ''
      const text = answer(said)
      const id = `msg-${sessionId}-${++line}`
      yield stream({ type: 'message_start', message: { id } })
      yield stream({ type: 'content_block_start', index: 0, content_block: { type: 'text' } })
      yield stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
      yield stream({ type: 'content_block_stop', index: 0 })
      await options.sessionStore?.append({ projectKey: 'project', sessionId }, [
        { type: 'user', uuid: `${id}-u`, message: { role: 'user', content: said } },
        {
          type: 'assistant',
          uuid: `${id}-a`,
          message: { role: 'assistant', content: [{ type: 'text', text }] }
        }
      ])
      yield { type: 'result', subtype: 'success', is_error: false, result: text } as AgentMessage
    })() as unknown as ReturnType<AgentQuery>
  )
}

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-history-test-'))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000)
})

afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  await rm(dataDirectory, { recursive: true, force: true })
})

/**
 * Registers the main module with `query` against a fake context with an API key, whose
 * storage is `storedValues` (shared to stand for a restart).
 */
async function setup(query: AgentQuery, storedValues = new Map<string, unknown>()) {
  const ctx = fakeDesktopMainContext({ dataDirectory }, { storedValues })
  ctx.secretValues.set('anthropic-api-key', KEY)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  const send = (chatId: string, prompt: string) => call('plugin:ai-chat:send', { chatId, prompt })
  /** The texts streamed to `chatId`, in order. */
  const texts = (chatId: string) =>
    ctx.pushed
      .map(({ data }) => data as { chatId: string; event: { type: string; text?: string } })
      .filter((push) => push.chatId === chatId && push.event.type === 'item-delta')
      .map(({ event }) => event.text)
  return { ctx, call, send, texts, storedValues }
}

describe('ai-chat history', () => {
  it('has no saved chats at first', async () => {
    const { call } = await setup(agent(SESSION_A))
    expect(await call('plugin:ai-chat:chats')).toEqual([])
  })

  it('saves a chat once it has run a turn, titled from its first message', async () => {
    const { call, send } = await setup(agent(SESSION_A))

    await send('chat-a', 'What is a monad?\nExplain simply.')
    vi.setSystemTime(5_000)
    await send('chat-a', 'And a functor?')

    expect(await call('plugin:ai-chat:chats')).toEqual([
      { id: 'chat-a', title: 'What is a monad?', createdAt: 1_000, updatedAt: 5_000 }
    ])
  })

  it('lists the chats most recently active first', async () => {
    const { call, send } = await setup(agent(SESSION_A))

    await send('chat-a', 'First')
    vi.setSystemTime(2_000)
    await send('chat-b', 'Second')
    vi.setSystemTime(3_000)
    await send('chat-a', 'Back to the first')

    const chats = (await call('plugin:ai-chat:chats')) as { id: string }[]
    expect(chats.map(({ id }) => id)).toEqual(['chat-a', 'chat-b'])
  })

  it('keeps the chats across a restart, in the plugin storage', async () => {
    const storedValues = new Map<string, unknown>()
    await (await setup(agent(SESSION_A), storedValues)).send('chat-a', 'Hi')

    const { call } = await setup(agent(SESSION_A), storedValues)

    expect(await call('plugin:ai-chat:chats')).toEqual([
      { id: 'chat-a', title: 'Hi', createdAt: 1_000, updatedAt: 1_000 }
    ])
  })

  it('opens a saved chat with its turns, rebuilt from its saved transcript', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(SESSION_A), storedValues)
    await first.send('chat-a', 'Hi')
    await first.send('chat-a', 'And then?')

    const { call } = await setup(agent(SESSION_A), storedValues)

    expect(await call('plugin:ai-chat:open-chat', 'chat-a')).toEqual({
      chat: { id: 'chat-a', title: 'Hi', createdAt: 1_000, updatedAt: 1_000 },
      turns: [
        {
          id: 'turn-1',
          prompt: 'Hi',
          status: 'completed',
          items: [{ id: expect.any(String), kind: 'text', text: 'Re: Hi', streaming: false }]
        },
        {
          id: 'turn-2',
          prompt: 'And then?',
          status: 'completed',
          items: [{ id: expect.any(String), kind: 'text', text: 'Re: And then?', streaming: false }]
        }
      ]
    })
  })

  // The assistant panel's message keeps the name of the page it shared, never the page's text.
  it('reopens a chat with the names of the pages its messages shared, and keeps none of their text', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(SESSION_A), storedValues)
    const context = 'The user is on the page "/plan". PAGE-TEXT-NOT-KEPT'
    await first.call('plugin:ai-chat:send', { chatId: 'chat-a', prompt: 'Hi', context, contextName: 'Weekly plan' })
    await first.send('chat-a', 'And then?')
    await first.call('plugin:ai-chat:send', { chatId: 'chat-a', prompt: 'Hi', context, contextName: '/plan' })

    const { call } = await setup(agent(SESSION_A), storedValues)

    const opened = (await call('plugin:ai-chat:open-chat', 'chat-a')) as { turns: { prompt: string; shared?: string }[] }
    expect(opened.turns.map(({ prompt, shared }) => [prompt, shared])).toEqual([
      ['Hi', 'Weekly plan'],
      ['And then?', undefined],
      ['Hi', '/plan']
    ])
    expect(JSON.stringify([...storedValues])).not.toContain('PAGE-TEXT-NOT-KEPT')
  })

  it('opens nothing for a chat that was never saved', async () => {
    const { call } = await setup(agent(SESSION_A))
    expect(await call('plugin:ai-chat:open-chat', 'chat-x')).toBeNull()
  })

  it("resumes a reopened chat after a restart with its saved session, through the session store", async () => {
    const storedValues = new Map<string, unknown>()
    const firstQuery = agent(SESSION_A)
    await (await setup(firstQuery, storedValues)).send('chat-a', 'My name is Ada.')
    expect(firstQuery.mock.calls[0]![0].options.resume).toBeUndefined()

    const query = agent(SESSION_A)
    await (await setup(query, storedValues)).send('chat-a', 'What is my name?')

    const { options } = query.mock.calls[0]![0]
    expect(options.resume).toBe(SESSION_A)
    // The SDK loads the session's transcript from the store before it resumes it.
    const transcript = await options.sessionStore!.load({ projectKey: 'any', sessionId: SESSION_A })
    expect(JSON.stringify(transcript)).toContain('My name is Ada.')
  })

  it('runs two chats at once without mixing their replies or sessions', async () => {
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const sessions: Record<string, string> = { 'chat-a': SESSION_A, 'chat-b': SESSION_B }
    const queries = { 'chat-a': agent(SESSION_A, () => 'A', () => held), 'chat-b': agent(SESSION_B, () => 'B') }
    const query = vi.fn<AgentQuery>((params) => {
      const chatId = Object.keys(sessions).find((id) => params.options.cwd!.endsWith(id))!
      return queries[chatId as keyof typeof queries](params)
    })
    const { call, send, texts } = await setup(query)

    // Chat A's reply is held while chat B's runs through.
    const turnA = send('chat-a', 'To A')
    expect(await send('chat-b', 'To B')).toEqual({ status: 'completed' })
    release()
    expect(await turnA).toEqual({ status: 'completed' })

    expect(texts('chat-a')).toEqual(['A'])
    expect(texts('chat-b')).toEqual(['B'])

    await send('chat-a', 'Again A')
    await send('chat-b', 'Again B')
    const resumed = query.mock.calls.slice(2).map(([params]) => params.options.resume)
    expect(resumed).toEqual([SESSION_A, SESSION_B])
    const opened = (await call('plugin:ai-chat:open-chat', 'chat-b')) as {
      turns: { prompt: string }[]
    }
    expect(opened.turns.map(({ prompt }) => prompt)).toEqual(['To B', 'Again B'])
  })

  it('deletes a chat: its list entry, its saved transcript and its local copy', async () => {
    const query = vi.fn<AgentQuery>((params) =>
      (params.options.cwd!.endsWith('chat-a') ? agent(SESSION_A) : agent(SESSION_B))(params)
    )
    const { call, send, storedValues } = await setup(query)
    await send('chat-a', 'Hi')
    await send('chat-b', 'Hello')
    // The SDK's local copy of each transcript, under CLAUDE_CONFIG_DIR.
    const projects = join(dataDirectory, 'claude', 'projects', '-some-project')
    await mkdir(join(projects, SESSION_A, 'subagents'), { recursive: true })
    await writeFile(join(projects, `${SESSION_A}.jsonl`), '{}\n')
    await writeFile(join(projects, `${SESSION_B}.jsonl`), '{}\n')

    await call('plugin:ai-chat:delete-chat', 'chat-a')

    expect(await call('plugin:ai-chat:chats')).toEqual([
      expect.objectContaining({ id: 'chat-b' })
    ])
    expect(await call('plugin:ai-chat:open-chat', 'chat-a')).toBeNull()
    expect(JSON.stringify([...storedValues])).not.toContain(SESSION_A)
    expect(await readdir(projects)).toEqual([`${SESSION_B}.jsonl`])
    expect(await readdir(join(dataDirectory, 'chats'))).toEqual(['chat-b'])
  })

  it("deletes the local copy a chat on the Claude Code login left in Claude Code's config folder", async () => {
    const userConfig = join(dataDirectory, 'user-claude')
    vi.stubEnv('CLAUDE_CONFIG_DIR', userConfig)
    const query = vi.fn<AgentQuery>((params) =>
      (params.options.cwd!.endsWith('chat-a') ? agent(SESSION_A) : agent(SESSION_B))(params)
    )
    const { call, send } = await setup(query)
    await send('chat-a', 'Hi')
    await send('chat-b', 'Hello')
    const projects = join(userConfig, 'projects', '-some-project')
    await mkdir(join(projects, SESSION_A, 'subagents'), { recursive: true })
    await writeFile(join(projects, `${SESSION_A}.jsonl`), '{}\n')
    await writeFile(join(projects, `${SESSION_B}.jsonl`), '{}\n')
    await writeFile(join(projects, 'notes.txt'), 'mine\n')

    await call('plugin:ai-chat:delete-chat', 'chat-a')

    expect((await readdir(projects)).sort()).toEqual([`${SESSION_B}.jsonl`, 'notes.txt'])
  })

  it('never deletes through a project folder that is a link to another folder', async () => {
    const userConfig = join(dataDirectory, 'user-claude')
    vi.stubEnv('CLAUDE_CONFIG_DIR', userConfig)
    const { call, send } = await setup(vi.fn<AgentQuery>(agent(SESSION_A)))
    await send('chat-a', 'Hi')
    const elsewhere = join(dataDirectory, 'elsewhere')
    await mkdir(join(elsewhere, SESSION_A), { recursive: true })
    await writeFile(join(elsewhere, `${SESSION_A}.jsonl`), 'mine\n')
    await mkdir(join(userConfig, 'projects'), { recursive: true })
    await symlink(elsewhere, join(userConfig, 'projects', '-linked-project'))

    await call('plugin:ai-chat:delete-chat', 'chat-a')

    expect((await readdir(elsewhere)).sort()).toEqual([SESSION_A, `${SESSION_A}.jsonl`])
  })

  it('deletes a chat when Claude Code\'s projects folder holds a plain file too', async () => {
    const userConfig = join(dataDirectory, 'user-claude')
    vi.stubEnv('CLAUDE_CONFIG_DIR', userConfig)
    const { call, send } = await setup(vi.fn<AgentQuery>(agent(SESSION_A)))
    await send('chat-a', 'Hi')
    const projects = join(userConfig, 'projects')
    await mkdir(join(projects, '-some-project'), { recursive: true })
    await writeFile(join(projects, '.DS_Store'), '')
    await writeFile(join(projects, '-some-project', `${SESSION_A}.jsonl`), '{}\n')

    await call('plugin:ai-chat:delete-chat', 'chat-a')

    expect(await readdir(join(projects, '-some-project'))).toEqual([])
    expect(await call('plugin:ai-chat:chats')).toEqual([])
  })

  it("never deletes Claude Code's own folders for a session id that isn't a UUID", async () => {
    const userConfig = join(dataDirectory, 'user-claude')
    vi.stubEnv('CLAUDE_CONFIG_DIR', userConfig)
    const { call, send } = await setup(vi.fn<AgentQuery>(agent('memory')))
    await send('chat-a', 'Hi')
    const memory = join(userConfig, 'projects', '-some-project', 'memory')
    await mkdir(memory, { recursive: true })
    await writeFile(join(memory, 'MEMORY.md'), 'mine\n')

    await call('plugin:ai-chat:delete-chat', 'chat-a')

    expect(await readdir(memory)).toEqual(['MEMORY.md'])
  })

  it('stops a running turn of the chat before deleting it', async () => {
    const query = vi.fn<AgentQuery>((params) =>
      agent(SESSION_A, undefined, () => new Promise<void>((_resolve, reject) => {
        params.options.abortController!.signal.addEventListener('abort', () =>
          reject(new Error('Claude Code process aborted by user'))
        )
      }))(params)
    )
    const { call, send } = await setup(query)
    const turn = send('chat-a', 'Hi')
    await vi.waitFor(async () => expect(await call('plugin:ai-chat:chats')).toHaveLength(1))

    await call('plugin:ai-chat:delete-chat', 'chat-a')

    expect(await turn).toEqual({ status: 'stopped' })
    expect(await call('plugin:ai-chat:chats')).toEqual([])
  })

  it('deletes nothing, without failing, for a chat that was never saved', async () => {
    const { call, send } = await setup(agent(SESSION_A))
    await send('chat-a', 'Hi')

    await call('plugin:ai-chat:delete-chat', 'chat-x')

    expect(await call('plugin:ai-chat:chats')).toHaveLength(1)
  })

  it.each([
    ['open-chat', []],
    ['open-chat', ['../outside']],
    ['open-chat', [{ chatId: 'chat-a' }]],
    ['delete-chat', []],
    ['delete-chat', ['../outside']],
    ['delete-chat', [42]]
  ])('rejects %s with %j', async (name, args) => {
    const { call } = await setup(agent(SESSION_A))
    await expect(call(`plugin:ai-chat:${name}`, ...args)).rejects.toThrow(/ai-chat.*chat id/)
  })
})
