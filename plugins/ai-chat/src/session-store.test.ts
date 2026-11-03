import { describe, expect, it } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createSessionStore } from './session-store'

const PROJECT = '-data-chats-chat-1'
const SESSION = '3f0c3a8e-0000-4000-8000-000000000001'
const OTHER = '3f0c3a8e-0000-4000-8000-000000000002'
const KEY = { projectKey: PROJECT, sessionId: SESSION }

const entry = (uuid: string, text = uuid) => ({
  type: 'user',
  uuid,
  timestamp: '2026-11-03T10:00:00.000Z',
  message: { role: 'user', content: text }
})

/** A store over a fake plugin storage, whose clock reads `clock.now`. */
function setup(storedValues = new Map<string, unknown>()) {
  const clock = { now: 1_000 }
  const ctx = fakeDesktopMainContext({}, { storedValues })
  const store = createSessionStore(ctx.storage, { now: () => clock.now })
  return { store, clock, storedValues }
}

describe('session store over the plugin storage', () => {
  it('loads null for a session that was never written', async () => {
    const { store } = setup()
    expect(await store.load(KEY)).toBeNull()
  })

  it('loads the entries appended to a session, in append order', async () => {
    const { store } = setup()

    await store.append(KEY, [entry('a'), entry('b')])
    await store.append(KEY, [entry('c')])

    expect(await store.load(KEY)).toEqual([entry('a'), entry('b'), entry('c')])
  })

  it('keeps the entries across a restart, in the plugin storage', async () => {
    const storedValues = new Map<string, unknown>()
    await setup(storedValues).store.append(KEY, [entry('a')])

    expect(await setup(storedValues).store.load(KEY)).toEqual([entry('a')])
  })

  it('ignores an entry whose uuid it already holds, and appends entries without one', async () => {
    const { store } = setup()
    const title = { type: 'custom-title', customTitle: 'Hi' }

    await store.append(KEY, [entry('a'), title])
    await store.append(KEY, [entry('a', 'retried'), entry('b'), title])

    expect(await store.load(KEY)).toEqual([entry('a'), title, entry('b'), title])
  })

  it('persists concurrent appends in call order, losing none', async () => {
    const { store } = setup()

    await Promise.all([
      store.append(KEY, [entry('a')]),
      store.append(KEY, [entry('b')]),
      store.append({ ...KEY, sessionId: OTHER }, [entry('c')])
    ])

    expect(await store.load(KEY)).toEqual([entry('a'), entry('b')])
    expect(await store.load({ ...KEY, sessionId: OTHER })).toEqual([entry('c')])
  })

  it('loads a session under any project key: a chat linked to a folder later keeps its transcript', async () => {
    const { store } = setup()
    await store.append(KEY, [entry('a')])

    expect(await store.load({ projectKey: '-Users-me-project', sessionId: SESSION })).toEqual([
      entry('a')
    ])
  })

  it("lists a project's sessions with the time each was last written", async () => {
    const { store, clock } = setup()
    await store.append(KEY, [entry('a')])
    clock.now = 2_000
    await store.append({ projectKey: PROJECT, sessionId: OTHER }, [entry('b')])
    await store.append({ projectKey: 'elsewhere', sessionId: 'x' }, [entry('c')])

    const sessions = await store.listSessions!(PROJECT)

    expect(sessions).toEqual(
      expect.arrayContaining([
        { sessionId: SESSION, mtime: 1_000 },
        { sessionId: OTHER, mtime: 2_000 }
      ])
    )
    expect(sessions).toHaveLength(2)
  })

  it('keeps subagent transcripts apart, and lists them as subkeys of their session', async () => {
    const { store } = setup()
    const subagent = { ...KEY, subpath: 'subagents/agent-1' }

    await store.append(KEY, [entry('a')])
    await store.append(subagent, [entry('s')])

    expect(await store.load(KEY)).toEqual([entry('a')])
    expect(await store.load(subagent)).toEqual([entry('s')])
    expect(await store.listSubkeys!(KEY)).toEqual(['subagents/agent-1'])
    expect(await store.listSessions!(PROJECT)).toHaveLength(1)
  })

  it('deletes a session with its subagent transcripts, leaving the others', async () => {
    const { store, storedValues } = setup()
    await store.append(KEY, [entry('a')])
    await store.append({ ...KEY, subpath: 'subagents/agent-1' }, [entry('s')])
    await store.append({ ...KEY, sessionId: OTHER }, [entry('b')])

    await store.delete!(KEY)

    expect(await store.load(KEY)).toBeNull()
    expect(await store.load({ ...KEY, subpath: 'subagents/agent-1' })).toBeNull()
    expect(await store.listSessions!(PROJECT)).toEqual([{ sessionId: OTHER, mtime: 1_000 }])
    expect(await store.load({ ...KEY, sessionId: OTHER })).toEqual([entry('b')])
    // Nothing of the deleted session stays in the storage.
    expect(JSON.stringify([...storedValues])).not.toContain(SESSION)
  })
})
