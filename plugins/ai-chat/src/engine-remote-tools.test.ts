// The remote MCP servers reach a turn of a chat with no folder (kit ADR 0014), and only that.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { CanUseTool, Options } from '@anthropic-ai/claude-agent-sdk'
import type { DesktopActionInfo } from '@nuxtbuilder/kit/main'
import { createChatEngine, type AgentQuery } from './engine'
import type { AgentMessage } from './events'
import { createPendingApprovals } from './pending-approvals'
import type { RemoteServerConnection } from './remote-tools'
import type { ChatLink } from './linking'
import { appToolSet } from './app-tools'

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-remote-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

const LINEAR: RemoteServerConnection = {
  server: {
    name: 'linear',
    origin: 'https://linear.example.com',
    readOnlyTools: ['list_issues'],
    headerNames: ['x-key']
  },
  url: 'https://linear.example.com/mcp',
  headers: { 'x-key': 'secret-1' }
}

const ADD: DesktopActionInfo = {
  id: 'tasks__add',
  pluginId: 'tasks',
  name: 'add',
  description: 'Adds a task.',
  readOnly: false,
  input: z.object({ title: z.string() })
}

interface Setup {
  remote?: RemoteServerConnection[]
  actions?: DesktopActionInfo[]
  link?: ChatLink
}

/** Runs one turn of `chat-1` and answers the options it was given; the turn is stopped at once. */
async function turnOptions({ remote = [], actions = [], link }: Setup): Promise<Options> {
  const seen: Options[] = []
  const query = vi.fn<AgentQuery>(
    (params) =>
      (async function* () {
        seen.push(params.options)
        yield { type: 'system', subtype: 'init', session_id: '3f0c3a8e-0000-4000-8000-00000000000c' } as AgentMessage
        const signal = params.options.abortController!.signal
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
      })() as unknown as ReturnType<AgentQuery>
  )
  const assistant = {
    actions: () => actions,
    runAction: async () => ({}),
    commands: () => [],
    runCommand: async () => {},
    pages: [],
    settingsSections: [],
    open: () => {}
  }
  const engine = createChatEngine({
    query,
    emit: () => {},
    dataDirectory,
    readApiKey: async () => 'sk-ant-api03-test-key-0123456789',
    sessions: { sessionStore: {} as never, sessionOf: async () => undefined, saveTurn: async () => {} },
    links: { linkOf: async () => link },
    approvals: createPendingApprovals(),
    appTools: (signal) => appToolSet(assistant as never, signal),
    remoteServers: async () => remote
  })
  const turn = engine.send('chat-1', 'Hello')
  await vi.waitFor(() => expect(seen).toHaveLength(1))
  engine.stop('chat-1')
  await turn
  return seen[0]!
}

const callOptions = { signal: new AbortController().signal, toolUseID: 't1' } as Parameters<CanUseTool>[2]

describe('a turn of a chat with no folder', () => {
  it('gets the remote servers, with their headers, next to the app server', async () => {
    const options = await turnOptions({ remote: [LINEAR], actions: [ADD] })
    expect(options.mcpServers).toEqual({
      app: expect.objectContaining({ type: 'sdk', name: 'app' }),
      linear: { type: 'http', url: 'https://linear.example.com/mcp', headers: { 'x-key': 'secret-1' } }
    })
    expect(options.allowedTools).toBeUndefined()
  })

  it('gets the remote servers when the app has no actions', async () => {
    const options = await turnOptions({ remote: [LINEAR] })
    expect(Object.keys(options.mcpServers ?? {})).toEqual(['linear'])
    expect(options.tools).toEqual([])
    expect(options.canUseTool).toEqual(expect.any(Function))
  })

  it('runs a read-only remote tool, asks about the others, and still denies a tool it does not have', async () => {
    const options = await turnOptions({ remote: [LINEAR] })
    const canUseTool = options.canUseTool!
    expect(await canUseTool('mcp__linear__list_issues', {}, callOptions)).toMatchObject({ behavior: 'allow' })
    expect(await canUseTool('Bash', {}, callOptions)).toMatchObject({ behavior: 'deny' })
    // Asking waits for the user's answer: the call stays pending.
    const asked = canUseTool('mcp__linear__create_issue', {}, callOptions)
    expect(await Promise.race([asked.then(() => 'answered'), Promise.resolve('waiting')])).toBe('waiting')
  })

  it('keeps the app\'s actions behind their own permission', async () => {
    const options = await turnOptions({ remote: [LINEAR], actions: [ADD] })
    const asked = options.canUseTool!('mcp__app__tasks__add', { title: 'x' }, callOptions)
    expect(await Promise.race([asked.then(() => 'answered'), Promise.resolve('waiting')])).toBe('waiting')
  })

  it('has no MCP servers when there are no remote servers and no actions', async () => {
    const options = await turnOptions({})
    expect(options.mcpServers).toBeUndefined()
    expect(options.canUseTool).toBeUndefined()
  })
})

describe('a turn of a chat linked to a folder', () => {
  it('never gets the remote servers', async () => {
    const options = await turnOptions({
      remote: [LINEAR],
      link: { folder: dataDirectory, access: 'supervised' } satisfies ChatLink
    })
    expect(options.mcpServers).toBeUndefined()
  })
})
