// The @ mention channels, driven through the main module with the kit's fake main context.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const CHAT = 'chat-1'

let scratch: string
let dataDirectory: string
let folder: string

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'ai-chat-mentions-'))
  dataDirectory = join(scratch, 'data')
  folder = join(scratch, 'project')
  mkdirSync(dataDirectory)
  mkdirSync(join(folder, 'src'), { recursive: true })
  writeFileSync(join(folder, 'src', 'claude.ts'), '')
  writeFileSync(join(folder, 'README.md'), '')
  // A sibling of the linked folder: never offered, never referenced.
  writeFileSync(join(scratch, 'outside.txt'), '')
})

afterEach(() => rmSync(scratch, { recursive: true, force: true }))

async function setup() {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  await createAiChatMain({ query: vi.fn<AgentQuery>() })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  const link = async (chatId = CHAT) => {
    ctx.folderPicks.push(folder)
    await call('plugin:ai-chat:link-folder', chatId)
  }
  const search = (query: unknown, chatId: unknown = CHAT) =>
    call('plugin:ai-chat:search-entries', { chatId, query })
  const drop = (paths: unknown, chatId: unknown = CHAT) =>
    call('plugin:ai-chat:describe-dropped', { chatId, paths })
  return { link, search, drop, call }
}

describe('searching the files of a linked chat', () => {
  it("answers the linked folder's files that match the query, best first", async () => {
    const { link, search } = await setup()
    await link()

    expect(await search('cla')).toEqual([{ path: 'src/claude.ts', kind: 'file' }])
    expect(await search('')).toEqual([
      { path: 'src', kind: 'directory' },
      { path: 'README.md', kind: 'file' },
      { path: 'src/claude.ts', kind: 'file' }
    ])
  })

  it('offers nothing outside the folder, whatever the query', async () => {
    const { link, search } = await setup()
    await link()

    for (const query of ['outside', '../outside.txt', join(scratch, 'outside.txt'), '..']) {
      expect(await search(query)).toEqual([])
    }
  })

  it('refuses an unlinked chat', async () => {
    const { search } = await setup()

    await expect(search('cla')).rejects.toThrow(
      'Plugin "ai-chat" cannot search the files: Link a folder to the chat first.'
    )
  })

  it.each([
    ['an invalid chat id', 'not a chat id!', 'cla', 'the chat id is invalid.'],
    ['a query that is not text', CHAT, 42, 'the query must be text of at most 256 characters.'],
    ['a query that is too long', CHAT, 'a'.repeat(257), 'the query must be text of at most 256 characters.']
  ])('refuses %s', async (_case, chatId, query, problem) => {
    const { link, search } = await setup()
    await link()

    await expect(search(query, chatId)).rejects.toThrow(
      `Plugin "ai-chat" cannot search the files: ${problem}`
    )
  })
})

describe('describing the files dropped into a linked chat', () => {
  it('turns the dropped files of the folder into references and refuses the others', async () => {
    const { link, drop } = await setup()
    await link()

    expect(
      await drop([join(folder, 'src', 'claude.ts'), join(scratch, 'outside.txt'), join(folder, 'src')])
    ).toEqual({
      entries: [
        { path: 'src/claude.ts', kind: 'file' },
        { path: 'src', kind: 'directory' }
      ],
      refused: [join(scratch, 'outside.txt')]
    })
  })

  it('refuses an unlinked chat', async () => {
    const { drop } = await setup()

    await expect(drop([join(folder, 'README.md')])).rejects.toThrow(
      'Plugin "ai-chat" cannot add the dropped files: Link a folder to the chat first.'
    )
  })

  it.each([
    ['an invalid chat id', 'not a chat id!', [], 'the chat id is invalid.'],
    ['paths that are not a list', CHAT, 'README.md', 'the paths must be a list of at most 100 paths.'],
    ['too many paths', CHAT, Array.from({ length: 101 }, () => '/a'), 'the paths must be a list of at most 100 paths.']
  ])('refuses %s', async (_case, chatId, paths, problem) => {
    const { link, drop } = await setup()
    await link()

    await expect(drop(paths, chatId)).rejects.toThrow(
      `Plugin "ai-chat" cannot add the dropped files: ${problem}`
    )
  })
})
