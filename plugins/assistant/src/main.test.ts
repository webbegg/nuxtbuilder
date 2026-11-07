import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAssistantMain } from './main'
import { ASSISTANT_CHANNELS, type Triage } from './triage'

// `rename` passes through to the real one, unless a test makes the next call fail.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, rename: vi.fn(actual.rename) }
})

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }

const DAY = 86_400_000
const NOW = new Date(2026, 10, 7, 10, 15).getTime()
const updatedAt = '2026-11-07T08:00:00.000Z'
const key = 'github:notification:1'
const other = 'jira:ticket:ABC-1'

let dataDirectory: string
beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'assistant-main-'))
})
afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

async function start() {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  await createAssistantMain({ now: () => NOW })(ctx)
  const call = (channel: string, ...args: unknown[]) => ctx.handlers.get(channel)!(EVENT, ...args)
  return { ctx, call }
}

const file = () => join(dataDirectory, 'triage.json')

describe('assistant main module', () => {
  it('handles its four channels and nothing else, with no pushes or hooks', async () => {
    const { ctx } = await start()
    expect([...ctx.handlers.keys()].sort()).toEqual(Object.values(ASSISTANT_CHANNELS).sort())
    expect(ctx.pushed).toEqual([])
    expect(ctx.hooks).toEqual({ start: [], stop: [], resume: [], clockChange: [] })
  })

  it('has nothing triaged before anything was done', async () => {
    const { call } = await start()
    expect(await call(ASSISTANT_CHANNELS.triage)).toEqual({})
  })

  it('snoozes, discards and restores, answering the triage after each, kept in triage.json across restarts', async () => {
    const first = await start()
    expect(await first.call(ASSISTANT_CHANNELS.snooze, { key, updatedAt, preset: '1h' })).toEqual({
      [key]: { state: 'snoozed', until: NOW + 3_600_000, updatedAt, at: NOW }
    })
    const both = await first.call(ASSISTANT_CHANNELS.discard, { key: other, updatedAt }) as Triage
    expect(Object.keys(both).sort()).toEqual([key, other].sort())
    expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual(both)
    expect(await readdir(dataDirectory)).toEqual(['triage.json'])

    const second = await start()
    expect(await second.call(ASSISTANT_CHANNELS.triage)).toEqual(both)
    expect(await second.call(ASSISTANT_CHANNELS.restore, key)).toEqual({ [other]: both[other] })
    expect(await second.call(ASSISTANT_CHANNELS.triage)).toEqual({ [other]: both[other] })
  })

  it('snoozes until tomorrow at 09:00', async () => {
    const { call } = await start()
    expect(await call(ASSISTANT_CHANNELS.snooze, { key, updatedAt, preset: 'tomorrow' })).toEqual({
      [key]: { state: 'snoozed', until: new Date(2026, 10, 8, 9).getTime(), updatedAt, at: NOW }
    })
  })

  it('rejects arguments that are not what a channel takes, storing nothing', async () => {
    const { call } = await start()
    const bad: Array<[string, unknown]> = [
      [ASSISTANT_CHANNELS.snooze, undefined],
      [ASSISTANT_CHANNELS.snooze, 'x'],
      [ASSISTANT_CHANNELS.snooze, { key: 'nope', updatedAt, preset: '1h' }],
      [ASSISTANT_CHANNELS.snooze, { key, updatedAt: 'yesterday', preset: '1h' }],
      [ASSISTANT_CHANNELS.snooze, { key, updatedAt, preset: '1d' }],
      [ASSISTANT_CHANNELS.snooze, { key, updatedAt }],
      [ASSISTANT_CHANNELS.discard, { key: 7, updatedAt }],
      [ASSISTANT_CHANNELS.discard, { key, updatedAt: 3 }],
      [ASSISTANT_CHANNELS.discard, null],
      [ASSISTANT_CHANNELS.restore, { key }],
      [ASSISTANT_CHANNELS.restore, 'slack:message:1']
    ]
    for (const [channel, argument] of bad) await expect(call(channel, argument)).rejects.toThrow(/invalid/i)
    expect(await call(ASSISTANT_CHANNELS.triage)).toEqual({})
    expect(await readdir(dataDirectory)).toEqual([])
  })

  it('forgets the entries triaged over 30 days ago as it reads', async () => {
    await writeFile(file(), JSON.stringify({
      [key]: { state: 'discarded', updatedAt, at: NOW - 31 * DAY },
      [other]: { state: 'discarded', updatedAt, at: NOW - DAY }
    }))
    const { call } = await start()
    expect(await call(ASSISTANT_CHANNELS.triage)).toEqual({ [other]: { state: 'discarded', updatedAt, at: NOW - DAY } })
  })

  it('keeps a corrupt file aside, then starts from nothing triaged', async () => {
    await writeFile(file(), '{ not json')
    const { call } = await start()
    expect(await call(ASSISTANT_CHANNELS.triage)).toEqual({})
    const kept = join(dataDirectory, `triage.json.corrupt-${NOW}`)
    expect(await readdir(dataDirectory)).toEqual([`triage.json.corrupt-${NOW}`])
    expect(await readFile(kept, 'utf8')).toBe('{ not json')

    expect(await call(ASSISTANT_CHANNELS.discard, { key, updatedAt })).toEqual({ [key]: { state: 'discarded', updatedAt, at: NOW } })
    expect((await readdir(dataDirectory)).sort()).toEqual(['triage.json', `triage.json.corrupt-${NOW}`])
    expect(await readFile(kept, 'utf8')).toBe('{ not json')
  })

  it('keeps a file that is not a triage object aside too', async () => {
    await writeFile(file(), '[1, 2]')
    const { call } = await start()
    expect(await call(ASSISTANT_CHANNELS.discard, { key, updatedAt })).toEqual({ [key]: { state: 'discarded', updatedAt, at: NOW } })
    expect(await readFile(join(dataDirectory, `triage.json.corrupt-${NOW}`), 'utf8')).toBe('[1, 2]')
  })

  describe('when the file cannot be read for another reason than being missing', () => {
    const contents = JSON.stringify({ [other]: { state: 'discarded', updatedAt, at: NOW - DAY } })

    /** Every channel rejects, and nothing is written: the file stays as it was. */
    async function expectUntouched(call: (channel: string, ...args: unknown[]) => unknown) {
      await expect(call(ASSISTANT_CHANNELS.triage)).rejects.toThrow(/could not be read/i)
      await expect(call(ASSISTANT_CHANNELS.snooze, { key, updatedAt, preset: '1h' })).rejects.toThrow(/could not be read/i)
      await expect(call(ASSISTANT_CHANNELS.discard, { key, updatedAt })).rejects.toThrow(/could not be read/i)
      await expect(call(ASSISTANT_CHANNELS.restore, other)).rejects.toThrow(/could not be read/i)
      expect(await readdir(dataDirectory)).toEqual(['triage.json'])
    }

    it.skipIf(process.getuid?.() === 0 || process.platform === 'win32')('rejects without writing when the file is not readable', async () => {
      await writeFile(file(), contents)
      await chmod(file(), 0o000)
      const { call } = await start()
      try {
        await expectUntouched(call)
      } finally {
        await chmod(file(), 0o600)
      }
      expect(await readFile(file(), 'utf8')).toBe(contents)
    })

    it('rejects without writing when the path is not a file', async () => {
      await mkdir(file())
      const { call } = await start()
      await expectUntouched(call)
    })
  })

  it('removes the temporary file when the rename fails', async () => {
    const { call } = await start()
    vi.mocked(rename).mockRejectedValueOnce(new Error('EXDEV: cross-device link not permitted'))
    await expect(call(ASSISTANT_CHANNELS.discard, { key, updatedAt })).rejects.toThrow('EXDEV')
    expect(await readdir(dataDirectory)).toEqual([])
    // The next change goes through.
    expect(await call(ASSISTANT_CHANNELS.discard, { key, updatedAt })).toEqual({ [key]: { state: 'discarded', updatedAt, at: NOW } })
  })

  it('keeps every one of several changes sent at once', async () => {
    const { call } = await start()
    const keys = ['github:notification:1', 'github:notification:2', 'github:notification:3', 'jira:ticket:ABC-1']
    await Promise.all(keys.map((k) => call(ASSISTANT_CHANNELS.discard, { key: k, updatedAt })))
    expect(Object.keys(await call(ASSISTANT_CHANNELS.triage) as Triage).sort()).toEqual(keys.sort())
    expect(await readdir(dataDirectory)).toEqual(['triage.json'])
  })
})
