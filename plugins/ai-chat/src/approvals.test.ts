import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const CHAT = 'chat-1'

type QueryParams = Parameters<AgentQuery>[0]

/** One tool call the fake agent asks about: `name`, `input` and its tool use id. */
interface ToolCall {
  name: string
  input: Record<string, unknown>
  id?: string
}

/**
 * A fake SDK `query` that asks `canUseTool` about each of `calls` at once, as the SDK does for
 * parallel tool calls, and records the decisions in `decisions`. Until they all settle, the
 * turn runs; when its turn is aborted, it fails like the SDK's.
 */
function asking(calls: ToolCall[]) {
  const decisions: (PermissionResult | null)[] = []
  const query = vi.fn<AgentQuery>(
    ({ options }: QueryParams) =>
      (async function* () {
        yield { type: 'system', subtype: 'init', session_id: 'session-1' } as AgentMessage
        const canUseTool = options.canUseTool as CanUseTool
        const signal = options.abortController!.signal
        const aborted = new Promise<never>((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('Claude Code process aborted')))
        )
        const asked = calls.map(({ name, input, id }, index) =>
          canUseTool(name, input, {
            signal,
            toolUseID: id ?? `tool-${index + 1}`,
            requestId: `sdk-${index + 1}`
          }).then(
            (decision) => void decisions.push(decision)
          )
        )
        await Promise.race([Promise.all(asked), aborted])
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as AgentMessage
      })() as unknown as ReturnType<AgentQuery>
  )
  return { query, decisions }
}

let dataDirectory: string
let folder: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-approvals-data-'))
  folder = await mkdtemp(join(tmpdir(), 'ai-chat-approvals-folder-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
  await rm(folder, { recursive: true, force: true })
})

/** Registers the main module with `query` and links `folder` to `chatIds`. */
async function setup(query: AgentQuery, chatIds = [CHAT]) {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  ctx.secretValues.set('anthropic-api-key', KEY)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  for (const chatId of chatIds) {
    ctx.folderPicks.push(folder)
    await call('plugin:ai-chat:link-folder', chatId)
  }
  /** The events pushed for `chatId` other than the turn's start and end. */
  const events = (chatId = CHAT) =>
    ctx.pushed
      .map(({ data }) => data as { chatId: string; event: { type: string } & Record<string, unknown> })
      .filter((push) => push.chatId === chatId)
      .map(({ event }) => event)
      .filter(({ type }) => type !== 'turn-start' && type !== 'turn-end')
  /** Starts a turn of `chatId`; resolves with its result once it ends. */
  const send = (chatId = CHAT) => call('plugin:ai-chat:send', { chatId, prompt: 'Go' })
  /** Resolves with the requests pushed for `chatId` once there are `count` of them. */
  const requests = async (count: number, chatId = CHAT) => {
    await vi.waitFor(() => {
      const asked = events(chatId).filter(({ type }) => type.endsWith('-request'))
      if (asked.length < count) throw new Error('still waiting')
      // A loaded machine runs past `waitFor`'s 1 s default before the turn asks.
    }, { timeout: 10_000 })
    return events(chatId).filter(({ type }) => type.endsWith('-request')) as {
      type: string
      requestId: string
    }[]
  }
  const decide = (requestId: unknown, allow: unknown, chatId: unknown = CHAT) =>
    call('plugin:ai-chat:approve', { chatId, requestId, allow })
  const answer = (requestId: unknown, replies: unknown, chatId: unknown = CHAT) =>
    call('plugin:ai-chat:answer', { chatId, requestId, replies })
  return { ctx, call, events, send, requests, decide, answer }
}

const BASH: ToolCall = { name: 'Bash', input: { command: 'rm -rf build' } }
const EDIT: ToolCall = {
  name: 'Edit',
  input: { file_path: '/project/a.ts', old_string: 'a', new_string: 'b' }
}
const QUESTION: ToolCall = {
  name: 'AskUserQuestion',
  input: {
    questions: [
      {
        question: 'Which library?',
        header: 'Library',
        multiSelect: false,
        options: [
          { label: 'date-fns', description: 'Small' },
          { label: 'Luxon', description: 'Zones' }
        ]
      }
    ]
  }
}

describe('approval cards', () => {
  it('asks the page about a command, and runs it once the user allows it', async () => {
    const { query, decisions } = asking([BASH])
    const { send, requests, decide, events } = await setup(query)

    const turn = send()
    const [request] = await requests(1)

    expect(request).toEqual({
      type: 'approval-request',
      requestId: expect.any(String),
      toolUseId: 'tool-1',
      toolName: 'Bash',
      input: { command: 'rm -rf build' }
    })
    await decide(request!.requestId, true)

    expect(await turn).toEqual({ status: 'completed' })
    expect(decisions).toEqual([{ behavior: 'allow', updatedInput: { command: 'rm -rf build' } }])
    expect(events().at(-1)).toEqual({
      type: 'approval-resolved',
      requestId: request!.requestId,
      allow: true
    })
  })

  it('denies a file edit the user denies', async () => {
    const { query, decisions } = asking([EDIT])
    const { send, requests, decide, events } = await setup(query)

    const turn = send()
    const [request] = await requests(1)
    expect(request).toMatchObject({ toolName: 'Edit', input: EDIT.input })
    await decide(request!.requestId, false)

    await turn
    expect(decisions).toEqual([{ behavior: 'deny', message: 'The user denied this action.' }])
    expect(events().at(-1)).toEqual({
      type: 'approval-resolved',
      requestId: request!.requestId,
      allow: false
    })
  })

  it('settles an approval exactly once', async () => {
    const { query, decisions } = asking([BASH, EDIT])
    const { send, requests, decide, events } = await setup(query)

    const turn = send()
    const [first, second] = await requests(2)
    await decide(first!.requestId, false)

    await expect(decide(first!.requestId, true)).rejects.toThrow(/no longer waiting/)
    await decide(second!.requestId, true)
    await turn

    expect(decisions.map((decision) => decision?.behavior)).toEqual(['deny', 'allow'])
    expect(events().filter(({ type }) => type === 'approval-resolved')).toHaveLength(2)
  })

  it("refuses to settle another chat's approval", async () => {
    const { query, decisions } = asking([BASH])
    const { send, requests, decide } = await setup(query, [CHAT, 'chat-2'])

    const turn = send()
    const [request] = await requests(1)

    await expect(decide(request!.requestId, true, 'chat-2')).rejects.toThrow(/no longer waiting/)
    expect(decisions).toEqual([])
    await decide(request!.requestId, false)
    await turn
    expect(decisions).toEqual([{ behavior: 'deny', message: 'The user denied this action.' }])
  })

  it.each([
    ['an allow that is not a boolean', { allow: 'true' }],
    ['an allow that is missing', { allow: undefined }],
    ['an unknown request id', { requestId: 'not-a-request' }],
    ['a request id that is not text', { requestId: 42 }],
    ['an invalid chat id', { chatId: '../x' }]
  ])('refuses %s, keeping the approval pending', async (_name, change) => {
    const { query, decisions } = asking([BASH])
    const { send, requests, call, decide } = await setup(query)

    const turn = send()
    const [request] = await requests(1)
    const decision = { chatId: CHAT, requestId: request!.requestId, allow: true, ...change }

    await expect(call('plugin:ai-chat:approve', decision)).rejects.toThrow()
    expect(decisions).toEqual([])
    await decide(request!.requestId, false)
    await turn
  })

  it('refuses a decision that is not an object', async () => {
    const { call } = await setup(asking([]).query)
    await expect(call('plugin:ai-chat:approve', 'allow')).rejects.toThrow(/chat id/)
  })
})

describe('the app icon badge', () => {
  it('counts the approvals and questions waiting on the user, across chats', async () => {
    const { query } = asking([BASH, QUESTION])
    const { ctx, send, requests, decide, answer } = await setup(query, [CHAT, 'chat-2'])
    expect(ctx.badgeCount).toBe(0)

    const turns = [send(), send('chat-2')]
    const [bash, question] = await requests(2)
    await requests(2, 'chat-2')
    expect(ctx.badgeCount).toBe(4)

    await decide(bash!.requestId, true)
    expect(ctx.badgeCount).toBe(3)
    await answer(question!.requestId, [{ selected: ['date-fns'] }])
    expect(ctx.badgeCount).toBe(2)

    await ctx.handlers.get('plugin:ai-chat:stop')!(EVENT, 'chat-2')
    await Promise.all(turns)
    expect(ctx.badgeCount).toBe(0)
  })
})

describe('stopping a turn with pending approvals', () => {
  it('denies every pending approval when the user stops the reply', async () => {
    const { query, decisions } = asking([BASH, EDIT])
    const { send, requests, call, events } = await setup(query)

    const turn = send()
    const [first, second] = await requests(2)
    await call('plugin:ai-chat:stop', CHAT)

    expect(await turn).toEqual({ status: 'stopped' })
    expect(decisions).toEqual([
      { behavior: 'deny', message: 'The user stopped the reply.' },
      { behavior: 'deny', message: 'The user stopped the reply.' }
    ])
    expect(events().filter(({ type }) => type === 'approval-resolved')).toEqual([
      { type: 'approval-resolved', requestId: first!.requestId, allow: false },
      { type: 'approval-resolved', requestId: second!.requestId, allow: false }
    ])
  })

  it("leaves another chat's approvals pending when one chat stops", async () => {
    const one = asking([BASH])
    const two = asking([BASH])
    const query: ReturnType<typeof vi.fn<AgentQuery>> = vi.fn<AgentQuery>((params) =>
      (params.options.cwd === folder && query.mock.calls.length === 1 ? one : two).query(params)
    )
    const { send, requests, call, decide } = await setup(query, [CHAT, 'chat-2'])

    const first = send(CHAT)
    await requests(1, CHAT)
    const second = send('chat-2')
    const [request] = await requests(1, 'chat-2')
    await call('plugin:ai-chat:stop', CHAT)
    await first

    expect(two.decisions).toEqual([])
    await decide(request!.requestId, true, 'chat-2')
    await second
    expect(two.decisions).toEqual([{ behavior: 'allow', updatedInput: BASH.input }])
  })

  it('denies a pending approval the SDK aborts', async () => {
    const decisions: (PermissionResult | null)[] = []
    const query = vi.fn<AgentQuery>(
      ({ options }: QueryParams) =>
        (async function* () {
          const controller = new AbortController()
          const decision = (options.canUseTool as CanUseTool)('Bash', BASH.input, {
            signal: controller.signal,
            toolUseID: 'tool-1',
            requestId: 'sdk-1'
          })
          controller.abort()
          decisions.push(await decision)
          yield { type: 'result', subtype: 'success', is_error: false, result: '' } as AgentMessage
        })() as unknown as ReturnType<AgentQuery>
    )
    const { send, events } = await setup(query)

    await send()

    expect(decisions).toEqual([{ behavior: 'deny', message: 'The user stopped the reply.' }])
    expect(events().map(({ type }) => type)).toEqual(['approval-request', 'approval-resolved'])
  })

  it('denies pending approvals when the chat is deleted', async () => {
    const { query, decisions } = asking([BASH])
    const { send, requests, call } = await setup(query)

    const turn = send()
    await requests(1)
    await call('plugin:ai-chat:delete-chat', CHAT)

    expect(await turn).toEqual({ status: 'stopped' })
    expect(decisions).toEqual([{ behavior: 'deny', message: 'The user stopped the reply.' }])
  })

  it('denies pending approvals when the app stops', async () => {
    const { query, decisions } = asking([BASH])
    const { ctx, send, requests } = await setup(query)

    const turn = send()
    await requests(1)
    for (const hook of ctx.hooks.stop) await hook()

    expect(await turn).toEqual({ status: 'stopped' })
    expect(decisions).toEqual([{ behavior: 'deny', message: 'The user stopped the reply.' }])
  })
})

describe('question cards', () => {
  it("shows Claude's question, and returns the user's answers to it", async () => {
    const { query, decisions } = asking([QUESTION])
    const { send, requests, answer, events } = await setup(query)

    const turn = send()
    const [request] = await requests(1)
    expect(request).toEqual({
      type: 'question-request',
      requestId: expect.any(String),
      toolUseId: 'tool-1',
      questions: [
        {
          question: 'Which library?',
          header: 'Library',
          multiSelect: false,
          options: [
            { label: 'date-fns', description: 'Small' },
            { label: 'Luxon', description: 'Zones' }
          ]
        }
      ]
    })
    await answer(request!.requestId, [{ selected: ['Luxon'] }])

    await turn
    expect(decisions).toEqual([
      {
        behavior: 'allow',
        updatedInput: { ...QUESTION.input, answers: { 'Which library?': 'Luxon' } }
      }
    ])
    expect(events().at(-1)).toEqual({
      type: 'approval-resolved',
      requestId: request!.requestId,
      allow: true
    })
  })

  it('refuses an answer that leaves a question unanswered, keeping the question pending', async () => {
    const { query, decisions } = asking([QUESTION])
    const { send, requests, answer } = await setup(query)

    const turn = send()
    const [request] = await requests(1)

    await expect(answer(request!.requestId, [{ selected: ['Moment'] }])).rejects.toThrow(
      /Answer every question/
    )
    expect(decisions).toEqual([])
    await answer(request!.requestId, [{ selected: [], other: 'Temporal' }])
    await turn
    expect(decisions).toEqual([
      {
        behavior: 'allow',
        updatedInput: { ...QUESTION.input, answers: { 'Which library?': 'Temporal' } }
      }
    ])
  })

  it('refuses to allow a question without answers, but lets the user dismiss it', async () => {
    const { query, decisions } = asking([QUESTION])
    const { send, requests, decide } = await setup(query)

    const turn = send()
    const [request] = await requests(1)

    await expect(decide(request!.requestId, true)).rejects.toThrow(/answer/)
    await decide(request!.requestId, false)

    await turn
    expect(decisions).toEqual([
      { behavior: 'deny', message: 'The user dismissed the question without answering.' }
    ])
  })

  it('refuses to answer an approval that is not a question', async () => {
    const { query, decisions } = asking([BASH])
    const { send, requests, answer, decide } = await setup(query)

    const turn = send()
    const [request] = await requests(1)

    await expect(answer(request!.requestId, [{ selected: ['x'] }])).rejects.toThrow(
      /no longer waiting/
    )
    expect(decisions).toEqual([])
    await decide(request!.requestId, false)
    await turn
  })

  it("refuses to answer another chat's question", async () => {
    const { query, decisions } = asking([QUESTION])
    const { send, requests, answer, decide } = await setup(query, [CHAT, 'chat-2'])

    const turn = send()
    const [request] = await requests(1)

    await expect(answer(request!.requestId, [{ selected: ['Luxon'] }], 'chat-2')).rejects.toThrow(
      /no longer waiting/
    )
    expect(decisions).toEqual([])
    await decide(request!.requestId, false)
    await turn
  })

  it('denies a question with nothing to show, without asking the page', async () => {
    const { query, decisions } = asking([{ name: 'AskUserQuestion', input: { questions: 'x' } }])
    const { send, events } = await setup(query)

    await send()

    expect(decisions).toEqual([
      { behavior: 'deny', message: 'The question had no valid questions to show.' }
    ])
    expect(events()).toEqual([])
  })

  it('denies an action it cannot show the page, instead of failing the turn', async () => {
    // A function can't be sent to the page: pushing the approval card fails.
    const { query, decisions } = asking([{ name: 'Bash', input: { command: 'ls', run: () => {} } }])
    const { send } = await setup(query)

    expect(await send()).toEqual({ status: 'completed' })

    expect(decisions).toEqual([
      { behavior: 'deny', message: 'The approval could not be shown to the user.' }
    ])
  })
})
