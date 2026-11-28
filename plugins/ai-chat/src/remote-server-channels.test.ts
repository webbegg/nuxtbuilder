// The remote MCP server channels of Settings → Claude (kit ADR 0014): header values go to the
// secrets and never come back; the turns of a chat with no folder get the saved servers.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'
import { REMOTE_SERVER_CHANNELS } from './remote-servers'
import { remoteServerSecret } from './remote-server-store'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/settings/ai-chat' } }
const SECRET = 'ak_live_0123456789'

const agent = () =>
  vi.fn<AgentQuery>(
    () =>
      (async function* () {
        yield { type: 'system', subtype: 'init', session_id: '3f0c3a8e-0000-4000-8000-00000000000d' } as AgentMessage
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as AgentMessage
      })() as unknown as ReturnType<AgentQuery>
  )

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-remote-channels-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

async function setup(storedValues = new Map<string, unknown>(), secretValues = new Map<string, string>()) {
  const query = agent()
  const ctx = fakeDesktopMainContext({ dataDirectory }, { pluginId: 'ai-chat', storedValues, secretValues })
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) =>
    Promise.resolve().then(() => ctx.handlers.get(channel)!(EVENT, ...args))
  const turnOptions = async () => {
    await call('plugin:ai-chat:send', { chatId: 'chat-1', prompt: 'Hi' })
    return vi.mocked(query).mock.calls.at(-1)![0].options
  }
  return { ctx, call, query, turnOptions, storedValues, secretValues }
}

/** A secret some providers, such as Composio, put in the URL itself. */
const URL_SECRET = 'sess_0123456789abcdef'

const LINEAR = {
  name: 'linear',
  url: `https://linear.example.com/mcp/${URL_SECRET}`,
  readOnlyTools: ['list_issues'],
  headers: { authorization: `Bearer ${SECRET}` }
}

describe('the remote server channels', () => {
  it('list no servers at first', async () => {
    const { call } = await setup()
    expect(await call(REMOTE_SERVER_CHANNELS.list)).toEqual([])
  })

  it('save a server, answering it with its origin and header names only', async () => {
    const { call, secretValues } = await setup()
    const answer = await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    expect(answer).toEqual([
      {
        name: 'linear',
        origin: 'https://linear.example.com',
        readOnlyTools: ['list_issues'],
        headerNames: ['authorization']
      }
    ])
    for (const secret of [SECRET, URL_SECRET]) {
      expect(JSON.stringify(answer)).not.toContain(secret)
      expect(JSON.stringify(await call(REMOTE_SERVER_CHANNELS.list))).not.toContain(secret)
      expect([...secretValues.values()].join()).toContain(secret)
    }
  })

  it('keep the stored list free of the URL and the header values', async () => {
    const { call, storedValues } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    expect(JSON.stringify([...storedValues.values()])).not.toContain(SECRET)
    expect(JSON.stringify([...storedValues.values()])).not.toContain(URL_SECRET)
  })

  it('keep the saved URL when a save leaves it out', async () => {
    const { call, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    await call(REMOTE_SERVER_CHANNELS.save, { name: 'linear', readOnlyTools: [] })
    expect((await turnOptions()).mcpServers).toEqual({
      linear: { type: 'http', url: LINEAR.url, headers: { authorization: `Bearer ${SECRET}` } }
    })
  })

  it('refuse a new server without a URL', async () => {
    const { call } = await setup()
    await expect(call(REMOTE_SERVER_CHANNELS.save, { name: 'linear', readOnlyTools: [] })).rejects.toThrow(/URL/)
    expect(await call(REMOTE_SERVER_CHANNELS.list)).toEqual([])
  })

  it('keep the saved headers when a save leaves them out', async () => {
    const { call, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    const answer = await call(REMOTE_SERVER_CHANNELS.save, { name: LINEAR.name, url: LINEAR.url, readOnlyTools: [] })
    expect(answer).toEqual([expect.objectContaining({ readOnlyTools: [], headerNames: ['authorization'] })])
    expect((await turnOptions()).mcpServers).toMatchObject({
      linear: { headers: { authorization: `Bearer ${SECRET}` } }
    })
  })

  it('replace the headers when a save gives new ones, and drop them all when it gives none', async () => {
    const { call, secretValues } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    await call(REMOTE_SERVER_CHANNELS.save, { ...LINEAR, headers: { 'x-key': 'other' } })
    expect([...secretValues.values()].join()).not.toContain(SECRET)
    const answer = await call(REMOTE_SERVER_CHANNELS.save, { ...LINEAR, headers: {} })
    expect(answer).toEqual([expect.objectContaining({ headerNames: [] })])
    expect([...secretValues.values()].join()).not.toContain('other')
    expect([...secretValues.values()].join()).toContain(URL_SECRET)
  })

  it('drop the saved headers when a save moves the server to another origin without new ones', async () => {
    const { call, secretValues, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    const answer = await call(REMOTE_SERVER_CHANNELS.save, {
      name: 'linear',
      url: 'https://elsewhere.example.net/mcp',
      readOnlyTools: []
    })
    expect(answer).toEqual([expect.objectContaining({ origin: 'https://elsewhere.example.net', headerNames: [] })])
    expect([...secretValues.values()].join()).not.toContain(SECRET)
    expect(JSON.stringify((await turnOptions()).mcpServers)).not.toContain(SECRET)
  })

  it('keep the saved headers when a save changes only the path on the same origin', async () => {
    const { call, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    await call(REMOTE_SERVER_CHANNELS.save, { name: 'linear', url: 'https://linear.example.com/v2/mcp', readOnlyTools: [] })
    expect((await turnOptions()).mcpServers).toMatchObject({
      linear: { url: 'https://linear.example.com/v2/mcp', headers: { authorization: `Bearer ${SECRET}` } }
    })
  })

  it('remove a server and its headers', async () => {
    const { call, secretValues } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    expect(await call(REMOTE_SERVER_CHANNELS.remove, 'linear')).toEqual([])
    expect(secretValues.size).toBe(0)
    expect(await call(REMOTE_SERVER_CHANNELS.remove, 'linear')).toEqual([])
  })

  it('refuse a malformed server without repeating a header value', async () => {
    const { call } = await setup()
    const error = await call(REMOTE_SERVER_CHANNELS.save, { ...LINEAR, headers: { 'x-key': `${SECRET}\n` } }).catch(
      (cause: unknown) => cause
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).not.toContain(SECRET)
    await expect(call(REMOTE_SERVER_CHANNELS.save, { ...LINEAR, name: 'app' })).rejects.toThrow(/app/)
    await expect(call(REMOTE_SERVER_CHANNELS.remove, 42)).rejects.toThrow()
    expect(await call(REMOTE_SERVER_CHANNELS.list)).toEqual([])
  })
})

describe('a turn of a chat with no folder', () => {
  it('gets each saved server with the headers from the secrets', async () => {
    const { call, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    expect((await turnOptions()).mcpServers).toEqual({
      linear: { type: 'http', url: LINEAR.url, headers: { authorization: `Bearer ${SECRET}` } }
    })
  })

  it('gets no server whose saved headers are gone, rather than calling it without them', async () => {
    const { call, secretValues, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    await call(REMOTE_SERVER_CHANNELS.save, { name: 'open', url: 'https://open.example.com/mcp', readOnlyTools: [] })
    secretValues.set(remoteServerSecret('linear'), JSON.stringify({ url: LINEAR.url, headers: {} }))
    expect(Object.keys((await turnOptions()).mcpServers ?? {})).toEqual(['open'])
  })

  it('gets no server whose saved URL is gone, or is on another origin than the one shown', async () => {
    const { call, secretValues, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, { name: 'gone', url: 'https://gone.example.com/mcp', readOnlyTools: [] })
    await call(REMOTE_SERVER_CHANNELS.save, { name: 'moved', url: 'https://moved.example.com/mcp', readOnlyTools: [] })
    secretValues.delete(remoteServerSecret('gone'))
    secretValues.set(remoteServerSecret('moved'), JSON.stringify({ url: 'https://other.example.net/mcp', headers: {} }))
    expect((await turnOptions()).mcpServers).toBeUndefined()
  })

  it('gets the other servers when the headers of one cannot be read', async () => {
    const { ctx, call, turnOptions } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    await call(REMOTE_SERVER_CHANNELS.save, { name: 'open', url: 'https://open.example.com/mcp', readOnlyTools: [] })
    const get = ctx.secrets.get.bind(ctx.secrets)
    vi.spyOn(ctx.secrets, 'get').mockImplementation(async (key: string) => {
      if (key === remoteServerSecret('linear')) throw new Error('The keychain is locked.')
      return get(key)
    })
    expect(Object.keys((await turnOptions()).mcpServers ?? {})).toEqual(['open'])
  })

  it('still runs when the servers cannot be read at all', async () => {
    const { ctx, turnOptions } = await setup()
    vi.spyOn(ctx.storage, 'get').mockImplementation(async (key: string) => {
      if (key === 'remote-servers') throw new Error('The storage file is damaged.')
      return undefined
    })
    expect((await turnOptions()).mcpServers).toBeUndefined()
  })

  it('gets no server whose stored entry is malformed', async () => {
    const stored = new Map<string, unknown>([['remote-servers', [{ name: 'app', url: 'https://x.example.com' }]]])
    const { turnOptions } = await setup(stored)
    expect((await turnOptions()).mcpServers).toBeUndefined()
  })
})

describe('an answer for another plugin (ask)', () => {
  it('never gets the remote servers', async () => {
    const { call, query } = await setup()
    await call(REMOTE_SERVER_CHANNELS.save, LINEAR)
    await call('plugin:ai-chat:ask', { system: 'S', prompt: 'P' })
    const options = vi.mocked(query).mock.calls.at(-1)![0].options
    expect(options.mcpServers ?? {}).toEqual({})
    expect(JSON.stringify(options)).not.toContain(SECRET)
    expect(JSON.stringify(options)).not.toContain(URL_SECRET)
  })
})
