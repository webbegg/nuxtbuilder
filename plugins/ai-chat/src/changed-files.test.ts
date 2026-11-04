// The files a turn of a linked chat changed: pushed after the turn, with a diff per file on the
// diff channel. Linked folders are real git repositories in temporary directories.
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'
import { MAX_DIFF_CHARS } from './checkpoint'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const CHAT = 'chat-1'

/** A fake SDK `query` whose turn runs `work` in its working folder, then succeeds. */
const working = (work: (cwd: string) => Promise<void>) =>
  vi.fn<AgentQuery>(
    ({ options }) =>
      (async function* () {
        yield { type: 'system', subtype: 'init', session_id: 'session-1' } as AgentMessage
        await work(options.cwd!)
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as AgentMessage
      })() as unknown as ReturnType<AgentQuery>
  )

let dataDirectory: string
let folder: string

beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'ai-chat-changes-data-'))
  folder = await mkdtemp(join(tmpdir(), 'ai-chat-changes-folder-'))
})

afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
  await rm(folder, { recursive: true, force: true })
})

/** Makes `folder` a git repository with one commit holding `a.txt`. */
async function gitRepository(): Promise<void> {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, stdio: 'ignore' })
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  await writeFile(join(folder, 'a.txt'), 'one\ntwo\n')
  git('add', '-A')
  git('commit', '-q', '-m', 'init')
}

/** Registers the main module with `query`; links `folder` to the chat unless `linked` is false. */
async function setup(query: AgentQuery, { linked = true, chatId = CHAT } = {}) {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  ctx.secretValues.set('anthropic-api-key', KEY)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  if (linked) {
    ctx.folderPicks.push(folder)
    await call('plugin:ai-chat:link-folder', chatId)
  }
  const events = (id = chatId) =>
    ctx.pushed
      .map(({ data }) => data as { chatId: string; event: { type: string } & Record<string, unknown> })
      .filter((push) => push.chatId === id)
      .map(({ event }) => event)
  const send = (id = chatId) => call('plugin:ai-chat:send', { chatId: id, prompt: 'Go' })
  const diff = (request: unknown) => call('plugin:ai-chat:diff', request)
  /** Links `folder` to chat `id` too. */
  const link = async (id: string) => {
    ctx.folderPicks.push(folder)
    await call('plugin:ai-chat:link-folder', id)
  }
  return { events, send, diff, link }
}

const editing = working(async (cwd) => {
  await writeFile(join(cwd, 'a.txt'), 'one\nTWO\nthree\n')
  await writeFile(join(cwd, 'b.txt'), 'new\n')
})

describe('changed files', () => {
  it('lists the files a turn changed in a git folder, just before the turn ends', async () => {
    await gitRepository()
    const { events, send } = await setup(editing)

    expect(await send()).toEqual({ status: 'completed' })

    const types = events().map(({ type }) => type)
    expect(types.slice(-2)).toEqual(['files-changed', 'turn-end'])
    const changed = events().find(({ type }) => type === 'files-changed')!
    expect(changed.files).toEqual([
      { path: 'a.txt', additions: 2, deletions: 1 },
      { path: 'b.txt', additions: 1, deletions: 0 }
    ])
    expect(changed.from).toMatch(/^[0-9a-f]{40}/)
    expect(changed.to).toMatch(/^[0-9a-f]{40}/)
    expect(changed.from).not.toBe(changed.to)
  })

  it('answers the diff of one changed file, and of the whole turn', async () => {
    await gitRepository()
    const { events, send, diff } = await setup(editing)
    await send()
    const { from, to } = events().find(({ type }) => type === 'files-changed')!

    const one = (await diff({ chatId: CHAT, from, to, path: 'a.txt' })) as string
    expect(one).toMatch(/-two\n\+TWO\n\+three\n/)
    expect(one).not.toMatch(/b\.txt/)

    const all = (await diff({ chatId: CHAT, from, to })) as string
    expect(all).toMatch(/\+\+\+ b\/a\.txt/)
    expect(all).toMatch(/\+\+\+ b\/b\.txt/)
  })

  it("refuses snapshots that are not one of the chat's turns", async () => {
    await gitRepository()
    const { events, send, diff, link } = await setup(editing)
    await send()
    const { from, to } = events().find(({ type }) => type === 'files-changed')!
    await link('chat-2')
    const refused = 'Plugin "ai-chat" cannot show the diff: The snapshots are not a turn of this chat.'

    // Reversed, mixed with an id git knows, or asked for by another chat linked to the folder.
    await expect(diff({ chatId: CHAT, from: to, to: from })).rejects.toThrow(refused)
    await expect(diff({ chatId: CHAT, from, to: from })).rejects.toThrow(refused)
    await expect(diff({ chatId: 'chat-2', from, to, path: 'a.txt' })).rejects.toThrow(refused)
  })

  it('cuts a diff too long to hold instead of failing', async () => {
    await gitRepository()
    const line = `${'x'.repeat(99)}\n`
    const { events, send, diff } = await setup(
      working((cwd) => writeFile(join(cwd, 'huge.txt'), line.repeat(700_000)))
    )
    await send()
    const { from, to } = events().find(({ type }) => type === 'files-changed')!

    const text = (await diff({ chatId: CHAT, from, to, path: 'huge.txt' })) as string
    expect(text.length).toBeLessThan(MAX_DIFF_CHARS + 100)
    expect(text).toMatch(/\n… \(diff truncated\)$/)
  }, 60_000)

  it('pushes no changed files when the turn changed nothing', async () => {
    await gitRepository()
    const { events, send } = await setup(working(async () => {}))

    await send()

    expect(events().map(({ type }) => type)).not.toContain('files-changed')
  })

  it('shows no changed files and no error for a folder that is not a git repository', async () => {
    const { events, send } = await setup(editing)

    expect(await send()).toEqual({ status: 'completed' })

    const types = events().map(({ type }) => type)
    expect(types).not.toContain('files-changed')
    expect(types).not.toContain('error')
  })

  it('pushes no changed files for an unlinked chat, whose diff is empty', async () => {
    const { events, send, diff } = await setup(editing, { linked: false })
    await send()

    expect(events().map(({ type }) => type)).not.toContain('files-changed')
    expect(await diff({ chatId: CHAT, from: 'a'.repeat(40), to: 'b'.repeat(40) })).toBe('')
  })

  it.each([
    [null, 'The request must be an object.'],
    [{ chatId: '../x', from: 'a'.repeat(40), to: 'b'.repeat(40) }, 'The chat id is invalid.'],
    [{ chatId: CHAT, from: '--output=/tmp/x', to: 'b'.repeat(40) }, 'Invalid snapshot id.'],
    [{ chatId: CHAT, from: 'a'.repeat(40), to: 'HEAD' }, 'Invalid snapshot id.'],
    [{ chatId: CHAT, from: 'a'.repeat(40), to: 'b'.repeat(40), path: 42 }, 'The file path is invalid.'],
    [{ chatId: CHAT, from: 'a'.repeat(40), to: 'b'.repeat(40), path: '' }, 'The file path is invalid.'],
    [{ chatId: CHAT, from: 'a'.repeat(40), to: 'b'.repeat(40), path: 'a\0b' }, 'The file path is invalid.']
  ])('refuses the diff request %j', async (request, problem) => {
    await gitRepository()
    const { diff } = await setup(editing)

    await expect(diff(request)).rejects.toThrow(`Plugin "ai-chat" cannot show the diff: ${problem}`)
  })
})
