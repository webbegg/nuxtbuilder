import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const CHAT = 'chat-1'
const SESSION = '3f0c3a8e-0000-4000-8000-00000000000a'

/** A fake SDK `query` that starts session `SESSION` and ends the turn at once. */
const agent = () =>
  vi.fn<AgentQuery>(
    () =>
      (async function* () {
        yield { type: 'system', subtype: 'init', session_id: SESSION } as AgentMessage
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as AgentMessage
      })() as unknown as ReturnType<AgentQuery>
  )

let dataDirectory: string
let folder: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-linking-data-'))
  folder = await mkdtemp(join(tmpdir(), 'ai-chat-linking-folder-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
  await rm(folder, { recursive: true, force: true })
})

/** Registers the main module with `query`, its storage in `storedValues` (new unless given). */
async function setup(query: AgentQuery, storedValues = new Map<string, unknown>()) {
  const ctx = fakeDesktopMainContext({ dataDirectory }, { storedValues })
  ctx.secretValues.set('anthropic-api-key', KEY)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  const send = (prompt = 'Hi', chatId = CHAT) => call('plugin:ai-chat:send', { chatId, prompt })
  const link = (chatId = CHAT) => call('plugin:ai-chat:link-folder', chatId)
  const setAccess = (access: unknown, chatId = CHAT) =>
    call('plugin:ai-chat:set-access', { chatId, access })
  /** The SDK options of the `index`th turn. */
  const options = (index = 0) => vi.mocked(query).mock.calls[index]![0].options
  return { ctx, call, send, link, setAccess, options, storedValues }
}

describe('linking a folder to a chat', () => {
  it('links the folder the user picks, in the safest access mode', async () => {
    const { ctx, link } = await setup(agent())
    ctx.folderPicks.push(folder)

    expect(await link()).toEqual({ folder, access: 'supervised' })
  })

  it('runs a linked chat in its folder, with the Claude Code tools and approvals', async () => {
    const query = agent()
    const { ctx, link, send, options } = await setup(query)
    ctx.folderPicks.push(folder)
    await link()

    expect(await send()).toEqual({ status: 'completed' })

    expect(options().cwd).toBe(folder)
    expect(options().tools).toEqual({ type: 'preset', preset: 'claude_code' })
    expect(options().permissionMode).toBe('default')
    expect(options().allowDangerouslySkipPermissions).toBeUndefined()
    expect(options().canUseTool).toEqual(expect.any(Function))
  })

  it("ignores the folder's own Claude settings, so they can't skip the approval cards", async () => {
    const { ctx, link, send, options } = await setup(agent())
    ctx.folderPicks.push(folder)
    await link()
    await send()

    expect(options().settingSources).toEqual([])
    expect(options().settings).toBeUndefined()
  })

  it('leaves the chat unlinked when the user cancels the picker', async () => {
    const { link, send, options } = await setup(agent())

    expect(await link()).toBeNull()
    await send()

    expect(options().tools).toEqual([])
    expect(options().cwd).toBe(join(dataDirectory, 'chats', CHAT))
    expect(options().canUseTool).toBeUndefined()
  })

  it('links one chat only: other chats stay unlinked', async () => {
    const { ctx, link, send, options } = await setup(agent())
    ctx.folderPicks.push(folder)
    await link('chat-a')

    await send('Hi', 'chat-b')

    expect(options().tools).toEqual([])
    expect(options().cwd).toBe(join(dataDirectory, 'chats', 'chat-b'))
  })

  it('runs in the access mode the user picks', async () => {
    const query = agent()
    const { ctx, link, setAccess, send, options } = await setup(query)
    ctx.folderPicks.push(folder)
    await link()

    expect(await setAccess('auto-accept-edits')).toEqual({ folder, access: 'auto-accept-edits' })
    await send()
    expect(await setAccess('full-access')).toEqual({ folder, access: 'full-access' })
    await send()

    expect(options(0).permissionMode).toBe('acceptEdits')
    expect(options(1).permissionMode).toBe('bypassPermissions')
    expect(options(1).allowDangerouslySkipPermissions).toBe(true)
    expect(options(1).settingSources).toEqual([])
  })

  it('keeps the access mode when the user links another folder', async () => {
    const other = await mkdtemp(join(tmpdir(), 'ai-chat-linking-other-'))
    try {
      const { ctx, link, setAccess } = await setup(agent())
      ctx.folderPicks.push(folder, other)
      await link()
      await setAccess('auto-accept-edits')

      expect(await link()).toEqual({ folder: other, access: 'auto-accept-edits' })
    } finally {
      await rm(other, { recursive: true, force: true })
    }
  })

  it.each([
    ['an unknown mode', 'bypassPermissions'],
    ['a mode in another case', 'FULL-ACCESS'],
    ['no mode', undefined],
    ['an object', { mode: 'full-access' }]
  ])('refuses %s, keeping the chat in its mode', async (_name, access) => {
    const { ctx, link, setAccess, send, options } = await setup(agent())
    ctx.folderPicks.push(folder)
    await link()

    await expect(setAccess(access)).rejects.toThrow(/access mode/)
    await send()

    expect(options().permissionMode).toBe('default')
  })

  it.each([
    ['chat id', { chatId: '../other', access: 'full-access' }, 'Plugin "ai-chat" cannot set the access mode: the chat id is invalid.'],
    ['access mode', { chatId: CHAT, access: 'bypassPermissions' }, 'Plugin "ai-chat" cannot set the access mode: the access mode is unknown.']
  ])('says which part of an access mode request is wrong: the %s', async (_name, request, message) => {
    const { call } = await setup(agent())
    await expect(call('plugin:ai-chat:set-access', request)).rejects.toThrow(message)
  })

  it('refuses an access mode for a chat with no linked folder', async () => {
    const { setAccess } = await setup(agent())
    await expect(setAccess('full-access')).rejects.toThrow(/Link a folder/)
  })

  it.each([
    ['no chat id', undefined],
    ['a path', '../other'],
    ['a number', 42]
  ])('refuses to link a folder to %s, without opening the picker', async (_name, chatId) => {
    const { ctx, call } = await setup(agent())
    ctx.folderPicks.push(folder)

    await expect(call('plugin:ai-chat:link-folder', chatId)).rejects.toThrow(/chat id/)
    expect(ctx.folderPicks).toEqual([folder])
  })

  it('refuses an access mode request that is not an object or has a bad chat id', async () => {
    const { call } = await setup(agent())
    await expect(call('plugin:ai-chat:set-access', 'full-access')).rejects.toThrow(/chat id/)
    await expect(
      call('plugin:ai-chat:set-access', { chatId: '../x', access: 'full-access' })
    ).rejects.toThrow(/chat id/)
  })

  it('ends the turn with an error when the linked folder is gone', async () => {
    const query = agent()
    const { ctx, link, send } = await setup(query)
    ctx.folderPicks.push(folder)
    await link()
    await rm(folder, { recursive: true })

    expect(await send()).toEqual({ status: 'error' })

    expect(query).not.toHaveBeenCalled()
    const errors = ctx.pushed
      .map(({ data }) => (data as { event: { type: string; text?: string } }).event)
      .filter((event) => event.type === 'error')
    expect(errors).toEqual([{ type: 'error', text: expect.stringContaining(folder) }])
  })
})

describe('a linked chat across restarts', () => {
  it('keeps the folder and access mode picked before its first message', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    first.ctx.folderPicks.push(folder)
    await first.link()
    await first.setAccess('auto-accept-edits')
    await first.send()

    const query = agent()
    const second = await setup(query, storedValues)
    const saved = (await second.call('plugin:ai-chat:open-chat', CHAT)) as { link?: unknown }
    expect(saved.link).toEqual({ folder, access: 'auto-accept-edits' })

    await second.send()
    expect(second.options().cwd).toBe(folder)
    expect(second.options().permissionMode).toBe('acceptEdits')
    expect(second.options().resume).toBe(SESSION)
  })

  it('keeps a folder linked, or an access mode changed, after the first message', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.send()
    first.ctx.folderPicks.push(folder)
    await first.link()
    await first.setAccess('full-access')

    const second = await setup(agent(), storedValues)
    const saved = (await second.call('plugin:ai-chat:open-chat', CHAT)) as { link?: unknown }

    expect(saved.link).toEqual({ folder, access: 'full-access' })
  })

  it('opens an unlinked chat with no link', async () => {
    const { send, call } = await setup(agent())
    await send()

    const saved = (await call('plugin:ai-chat:open-chat', CHAT)) as Record<string, unknown>

    expect(saved).not.toHaveProperty('link')
  })

  it('falls back to the safest mode when the stored access mode is unknown', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    first.ctx.folderPicks.push(folder)
    await first.link()
    await first.send()
    const index = storedValues.get('chats') as { chats: { link: { access: string } }[] }
    index.chats[0]!.link.access = 'yolo'

    const second = await setup(agent(), storedValues)
    const saved = (await second.call('plugin:ai-chat:open-chat', CHAT)) as { link?: unknown }
    await second.send()

    expect(saved.link).toEqual({ folder, access: 'supervised' })
    expect(second.options().permissionMode).toBe('default')
  })

  it.each([
    ['a relative folder', 'some/folder'],
    ['no folder', undefined],
    ['a folder that is not text', 42]
  ])('runs a chat whose stored link has %s unlinked', async (_name, stored) => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    first.ctx.folderPicks.push(folder)
    await first.link()
    await first.send()
    const index = storedValues.get('chats') as { chats: { link: { folder: unknown } }[] }
    index.chats[0]!.link.folder = stored

    const second = await setup(agent(), storedValues)
    await second.send()

    expect(second.options().tools).toEqual([])
    expect(second.options().cwd).toBe(join(dataDirectory, 'chats', CHAT))
  })

  it("forgets a deleted chat's link", async () => {
    const { ctx, link, call, send, options } = await setup(agent())
    ctx.folderPicks.push(folder)
    await link()

    await call('plugin:ai-chat:delete-chat', CHAT)
    await send()

    expect(options().tools).toEqual([])
  })
})
