// The turn's stop signal reaches the app's tools (kit ADR 0009): stopping a turn stops a running action.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createChatEngine, type AgentQuery } from './engine'
import type { AgentMessage } from './events'
import { createPendingApprovals } from './pending-approvals'

let dataDirectory: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-engine-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

/** A fake SDK `query` whose turn runs until it is stopped. */
const untilStopped = vi.fn<AgentQuery>(
  (params) =>
    (async function* () {
      yield { type: 'system', subtype: 'init', session_id: '3f0c3a8e-0000-4000-8000-00000000000b' } as AgentMessage
      const signal = params.options.abortController!.signal
      await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
    })() as unknown as ReturnType<AgentQuery>
)

function setup(): { engine: ReturnType<typeof createChatEngine>; signals: AbortSignal[] } {
  const signals: AbortSignal[] = []
  const engine = createChatEngine({
    query: untilStopped,
    emit: () => {},
    dataDirectory,
    readApiKey: async () => 'sk-ant-api03-test-key-0123456789',
    sessions: { sessionStore: {} as never, sessionOf: async () => undefined, saveTurn: async () => {} },
    links: { linkOf: async () => undefined },
    approvals: createPendingApprovals(),
    appTools: (signal) => {
      signals.push(signal)
      return undefined
    }
  })
  return { engine, signals }
}

describe('the app tools of a turn', () => {
  it('get the turn\'s signal, which aborts when the turn is stopped', async () => {
    const { engine, signals } = setup()
    const turn = engine.send('chat-1', 'List my tasks')
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    expect(signals[0]!.aborted).toBe(false)

    engine.stop('chat-1')
    expect(await turn).toEqual({ status: 'stopped' })
    expect(signals[0]!.aborted).toBe(true)
  })

  it('get a fresh signal for each turn', async () => {
    const { engine, signals } = setup()
    const first = engine.send('chat-1', 'One')
    await vi.waitFor(() => expect(signals).toHaveLength(1))
    engine.stop('chat-1')
    await first
    const second = engine.send('chat-1', 'Two')
    await vi.waitFor(() => expect(signals).toHaveLength(2))
    expect(signals[1]!.aborted).toBe(false)
    engine.stop('chat-1')
    await second
  })
})
