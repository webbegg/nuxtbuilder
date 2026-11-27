// The app's actions as tools of a chat with no folder (ADR 0009), through the main module.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk'
import type { DesktopActionInfo, DesktopAssistant } from '@nuxtbuilder/kit/main'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { A2UI_CATALOG_ID } from './a2ui'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const CHAT = 'chat-1'

const LIST: DesktopActionInfo = {
  id: 'tasks__list',
  pluginId: 'tasks',
  name: 'list',
  title: 'List the tasks',
  description: 'The tasks.',
  readOnly: true,
  input: z.object({})
}
const ADD: DesktopActionInfo = {
  id: 'tasks__add',
  pluginId: 'tasks',
  name: 'add',
  title: 'Add a task',
  description: 'Adds a task.',
  readOnly: false,
  input: z.object({ title: z.string() })
}

/**
 * A fake SDK `query` whose turn asks `canUseTool` about `toolName` with `input` (when given), then
 * ends; `decisions` gets each answer.
 */
const agent = (decisions: unknown[] = [], ask?: { toolName: string; input: Record<string, unknown> }) =>
  vi.fn<AgentQuery>(
    (params) =>
      (async function* () {
        yield { type: 'system', subtype: 'init', session_id: '3f0c3a8e-0000-4000-8000-00000000000a' } as AgentMessage
        if (ask) {
          const canUseTool = params.options.canUseTool as CanUseTool
          decisions.push(
            await canUseTool(ask.toolName, ask.input, {
              signal: params.options.abortController!.signal,
              toolUseID: 'tool-1'
            } as Parameters<CanUseTool>[2])
          )
        }
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as AgentMessage
      })() as unknown as ReturnType<AgentQuery>
  )

let dataDirectory: string
let folder: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-app-data-'))
  folder = await mkdtemp(join(tmpdir(), 'ai-chat-app-folder-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
  await rm(folder, { recursive: true, force: true })
})

async function setup(query: AgentQuery, actions: DesktopActionInfo[] | null = [LIST, ADD]) {
  const open = vi.fn(() => true)
  const runCommand = vi.fn<DesktopAssistant['runCommand']>(async () => {})
  const assistant: DesktopAssistant | undefined = actions === null ? undefined : {
    actions: () => actions,
    runAction: vi.fn(async () => ({})),
    commands: () => [{ id: 'tasks.new', label: 'New task' }],
    runCommand,
    pages: [
      { label: 'Tasks', path: '/tasks' },
      { label: 'Board', path: '/tasks/board' }
    ],
    settingsSections: ['general', 'ai-chat'],
    open
  }
  const ctx = fakeDesktopMainContext({ dataDirectory, assistant }, { pluginId: 'ai-chat' })
  ctx.secretValues.set('anthropic-api-key', 'sk-ant-api03-test-key-0123456789')
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) =>
    Promise.resolve().then(() => ctx.handlers.get(channel)!(EVENT, ...args))
  const send = () => call('plugin:ai-chat:send', { chatId: CHAT, prompt: 'Add "Ship" to my tasks' })
  const options = () => vi.mocked(query).mock.calls[0]![0].options
  const events = () =>
    ctx.pushed
      .filter(({ channel }) => channel === 'plugin:ai-chat:event')
      .map(({ data }) => (data as { event: Record<string, unknown> }).event)
  return { ctx, call, send, options, events, open, runCommand }
}

describe('the app’s actions in a chat with no folder', () => {
  it('serves them on the app MCP server, every call going through canUseTool', async () => {
    const { send, options } = await setup(agent())
    await send()

    expect(options().tools).toEqual([])
    expect(options().mcpServers).toEqual({ app: expect.objectContaining({ type: 'sdk', name: 'app' }) })
    // An allowed-tools entry would skip canUseTool for the whole tool, and the SDK warns about it.
    expect(options().allowedTools).toBeUndefined()
    expect(options().canUseTool).toEqual(expect.any(Function))
  })

  it('runs a read-only action without a card', async () => {
    const decisions: unknown[] = []
    const { send, events } = await setup(agent(decisions, { toolName: 'mcp__app__tasks__list', input: {} }))
    expect(await send()).toEqual({ status: 'completed' })
    expect(decisions).toEqual([{ behavior: 'allow', updatedInput: {} }])
    expect(events().some((event) => event.type === 'approval-request')).toBe(false)
  })

  it('shows an approval card before an action that changes something, and runs it once allowed', async () => {
    const decisions: unknown[] = []
    const query = agent(decisions, { toolName: 'mcp__app__tasks__add', input: { title: 'Ship' } })
    const { call, send, events } = await setup(query)

    const turn = send()
    await vi.waitFor(() => expect(events().some((event) => event.type === 'approval-request')).toBe(true))
    const request = events().find((event) => event.type === 'approval-request')!
    expect(request).toMatchObject({
      toolName: 'mcp__app__tasks__add',
      input: { title: 'Ship' },
      title: 'Claude wants to: Add a task (tasks)'
    })
    await call('plugin:ai-chat:approve', { chatId: CHAT, requestId: request.requestId, allow: true })

    expect(await turn).toEqual({ status: 'completed' })
    expect(decisions).toEqual([{ behavior: 'allow', updatedInput: { title: 'Ship' } }])
  })

  it('gives a chat no app server when the app has no actions', async () => {
    const { send, options } = await setup(agent(), [])
    await send()
    expect(options().mcpServers).toBeUndefined()
    expect(options().canUseTool).toBeUndefined()
  })

  it('gives a linked chat no app server: its tools work on the folder only', async () => {
    const { ctx, call, send, options } = await setup(agent())
    ctx.folderPicks.push(folder)
    await call('plugin:ai-chat:link-folder', CHAT)
    await send()
    expect(options().mcpServers).toBeUndefined()
  })
})

describe('ai-chat’s own actions', () => {
  it('lets the assistant open a page of the app and Settings, listing them for the model', async () => {
    const { ctx, open } = await setup(agent())
    const page = ctx.actions.get('open-page')!
    expect(page.readOnly).toBe(true)
    expect(page.description).toContain('/tasks (Tasks)')
    expect(page.description).toContain('/tasks/board (Board)')

    await expect(ctx.runAction('open-page', { path: '/tasks/board' })).resolves.toEqual({ opened: '/tasks/board' })
    expect(open).toHaveBeenCalledWith({ kind: 'page', path: '/tasks/board' })

    expect(ctx.actions.get('open-settings')!.description).toContain('general, ai-chat')
    await expect(ctx.runAction('open-settings', { section: 'ai-chat' })).resolves.toEqual({ opened: 'settings' })
    expect(open).toHaveBeenLastCalledWith({ kind: 'settings', section: 'ai-chat' })
  })

  it('says so when the page cannot be shown', async () => {
    const { ctx, open } = await setup(agent())
    open.mockReturnValue(false)
    await expect(ctx.runAction('open-page', { path: '/nope/../x' })).rejects.toThrow(/could not show/)
  })

  it('lists the page’s commands without asking, and runs one only as an action that needs approval', async () => {
    const { ctx, runCommand } = await setup(agent())
    expect(ctx.actions.get('list-commands')!.readOnly).toBe(true)
    expect(ctx.actions.get('run-command')!.readOnly).not.toBe(true)

    await expect(ctx.runAction('list-commands', {})).resolves.toEqual([{ id: 'tasks.new', label: 'New task' }])
    const { signal } = new AbortController()
    await expect(ctx.runAction('run-command', { id: 'tasks.new' }, { signal })).resolves.toEqual({ ran: 'tasks.new' })
    expect(runCommand).toHaveBeenCalledExactlyOnceWith('tasks.new', { signal })
  })

  it('lets the assistant show an A2UI surface without asking, checked whole against the catalog', async () => {
    const { ctx } = await setup(agent())
    expect(ctx.actions.has('show-card')).toBe(false)
    const show = ctx.actions.get('show-ui')!
    expect(show.readOnly).toBe(true)
    expect(show.description).toContain(A2UI_CATALOG_ID)
    expect(show.description).toMatch(/RadioGroup\(label/)

    const surface = (component: Record<string, unknown>) => ({
      messages: [
        { version: '1.0', createSurface: { surfaceId: 'today', catalogId: A2UI_CATALOG_ID, components: [{ id: 'root', ...component }] } }
      ]
    })
    await expect(ctx.runAction('show-ui', surface({ component: 'Text', text: 'Two meetings.' }))).resolves.toEqual({
      shown: 'today'
    })
    // The model reads A2UI's errors, with their paths, and fixes the call.
    await expect(ctx.runAction('show-ui', surface({ component: 'Text', text: 7 }))).rejects.toThrow(
      /VALIDATION_FAILED.*\/messages\/0\/createSurface\/components\/0\/text/s
    )
  })

  it('adds none in an app without an assistant panel', async () => {
    const { ctx } = await setup(agent(), null)
    expect(ctx.actions.size).toBe(0)
  })
})
