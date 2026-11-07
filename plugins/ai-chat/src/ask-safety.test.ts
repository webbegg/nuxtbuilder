import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }
const KEY = 'sk-ant-api03-verify-key-ZZZZ9999'
let dir: string
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'verify-ask-')) })
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

const q = (fn: (p: Parameters<AgentQuery>[0]) => AgentMessage[]) =>
  vi.fn<AgentQuery>((p) => (async function* () { yield* fn(p) })() as unknown as ReturnType<AgentQuery>)

async function setup(query: AgentQuery) {
  const ctx = fakeDesktopMainContext({ dataDirectory: dir })
  ctx.secretValues.set('anthropic-api-key', KEY)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => Promise.resolve().then(() => ctx.handlers.get(channel)!(EVENT, ...args))
  return { ctx, call }
}

describe('ask safety', () => {
  it('runs with no tools and no settings sources, resumes, answers via invoke without pushes or the key', async () => {
    const query = q(() => [{ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 's2', structured_output: { a: 1 } } as AgentMessage])
    const { ctx, call } = await setup(query)
    const res = await call('plugin:ai-chat:ask', { system: 'S', prompt: 'P', session: 's1', schema: { type: 'object' } })
    const opts = query.mock.calls[0]![0].options
    expect(opts.tools).toEqual([])
    expect(opts.settingSources).toEqual([])
    expect(opts.resume).toBe('s1')
    expect(opts.systemPrompt).toBe('S')
    expect(opts.outputFormat).toEqual({ type: 'json_schema', schema: { type: 'object' } })
    expect(opts.allowedTools ?? []).toEqual([])
    expect(opts.mcpServers ?? {}).toEqual({})
    expect(res).toEqual({ text: 'ok', session: 's2', structured: { a: 1 } })
    expect(ctx.pushed).toEqual([])
    expect(JSON.stringify(res)).not.toContain(KEY)
    // the key status channel answers only whether it is set
    expect(JSON.stringify(await call('plugin:ai-chat:api-key'))).not.toContain(KEY)
  })

  it('never returns the key in a failure', async () => {
    const query = q(() => { throw new Error(`401 invalid x-api-key ${KEY}`) })
    const { call } = await setup(query)
    const err = await call('plugin:ai-chat:ask', { system: 'S', prompt: 'P' }).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).not.toContain(KEY)
    const query2 = q(() => [{ type: 'result', subtype: 'error_during_execution', is_error: true, errors: [`bad ${KEY}`], session_id: 'x' } as unknown as AgentMessage])
    const s2 = await setup(query2)
    const err2 = await s2.call('plugin:ai-chat:ask', { system: 'S', prompt: 'P' }).catch((e: Error) => e)
    expect((err2 as Error).message).not.toContain(KEY)
  })

  it('rejects malformed requests without calling Claude', async () => {
    const query = q(() => [])
    const { call } = await setup(query)
    for (const bad of [null, {}, { system: 'S', prompt: '  ' }, { system: 'S', prompt: 'P', session: '../x' }, { system: 'S', prompt: 'P', schema: [] }, { system: 'S', prompt: 'x'.repeat(200_001) }]) {
      await expect(call('plugin:ai-chat:ask', bad)).rejects.toThrow()
    }
    expect(query).not.toHaveBeenCalled()
  })
})
