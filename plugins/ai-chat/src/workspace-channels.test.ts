// A linked chat's branches and branch mode, through the main module's channels, on real git
// repositories in temporary folders and a fake SDK `query`.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopMainContext } from '@nuxtbuilder/kit/main'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createAiChatMain, type AgentQuery } from './main'
import type { AgentMessage } from './events'
import type { ChatLink } from './linking'
import type { BranchList } from './workspace'
import { createTestRepository, gitSync, removeTestRepositoryTemplate, type TestRepository } from './test-repository'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/ai-chat' } }
const KEY = 'sk-ant-api03-test-key-0123456789'
const CHAT = 'chat-1'
const SESSION = '3f0c3a8e-0000-4000-8000-00000000000a'

/** A fake SDK `query` that starts session `SESSION` and ends the turn once `until` resolves. */
const agent = (until: Promise<void> = Promise.resolve()) =>
  vi.fn<AgentQuery>(
    () =>
      (async function* () {
        yield { type: 'system', subtype: 'init', session_id: SESSION } as AgentMessage
        await until
        yield { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as AgentMessage
      })() as unknown as ReturnType<AgentQuery>
  )

let repo: TestRepository
let dataDirectory: string

beforeEach(async () => {
  repo = await createTestRepository('ai-chat-workspace-')
  dataDirectory = join(repo.scratch, 'data')
})

afterEach(() => repo.remove())
afterAll(removeTestRepositoryTemplate)

/** Registers the main module with `query`, its storage in `storedValues` (new unless given). */
async function setup(
  query: AgentQuery = agent(),
  storedValues = new Map<string, unknown>(),
  pickFolder?: DesktopMainContext['pickFolder']
) {
  const ctx = fakeDesktopMainContext({ dataDirectory }, { storedValues })
  if (pickFolder) ctx.pickFolder = pickFolder
  ctx.secretValues.set('anthropic-api-key', KEY)
  await createAiChatMain({ query })(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return Promise.resolve().then(() => handler(EVENT, ...args))
  }
  const link = async (folder = repo.dir, chatId = CHAT) => {
    ctx.folderPicks.push(folder)
    return (await call('plugin:ai-chat:link-folder', chatId)) as ChatLink | null
  }
  const send = (prompt = 'Hi', chatId = CHAT) => call('plugin:ai-chat:send', { chatId, prompt })
  const branches = (chatId: unknown = CHAT) =>
    call('plugin:ai-chat:branches', chatId) as Promise<BranchList | null>
  const switchBranch = (name: unknown, chatId = CHAT) =>
    call('plugin:ai-chat:switch-branch', { chatId, name }) as Promise<BranchList>
  const createBranch = (name: unknown, chatId = CHAT) =>
    call('plugin:ai-chat:create-branch', { chatId, name }) as Promise<BranchList>
  const setMode = (mode: unknown, base?: string, chatId = CHAT) =>
    call('plugin:ai-chat:set-branch-mode', { chatId, mode, ...(base && { base }) }) as Promise<ChatLink>
  /** The SDK options of the `index`th turn. */
  const options = (index = 0) => vi.mocked(query).mock.calls[index]![0].options
  return { ctx, call, link, send, branches, switchBranch, createBranch, setMode, options, storedValues }
}

describe('the branches of a linked chat', () => {
  it('lists the branches of the linked folder, the current one first', async () => {
    const { link, branches } = await setup()
    await link()

    expect(await branches()).toEqual({
      current: 'main',
      branches: [
        { name: 'main', remote: false },
        { name: 'feature', remote: false },
        { name: 'origin/remote-only', remote: true }
      ]
    })
  })

  it('has none for an unlinked chat, or a folder that is not a git repository', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'ai-chat-workspace-plain-'))
    try {
      const { link, branches } = await setup()
      expect(await branches()).toBeNull()

      await link(plain)
      expect(await branches()).toBeNull()
    } finally {
      await rm(plain, { recursive: true, force: true })
    }
  })

  it('switches the linked folder to a listed branch', async () => {
    const { link, switchBranch } = await setup()
    await link()

    expect((await switchBranch('feature')).current).toBe('feature')
    expect(repo.git('branch', '--show-current')).toBe('feature')
  })

  it('creates a branch from the current one and switches to it', async () => {
    const { link, createBranch } = await setup()
    await link()

    expect((await createBranch('feat/new-thing')).current).toBe('feat/new-thing')
    expect(repo.git('branch', '--show-current')).toBe('feat/new-thing')
  })

  it.each(['-x', '--orphan=x', '..', 'a..b', 'bad name', 'x@{1}', 'ends.lock', '', 42, undefined])(
    'refuses %j as a new branch name and stays on main',
    async (name) => {
      const { link, createBranch } = await setup()
      await link()

      await expect(createBranch(name)).rejects.toThrow(/cannot create the branch: .*branch name/)
      expect(repo.git('branch', '--show-current')).toBe('main')
      expect(repo.git('for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('feature\nmain')
    }
  )

  it('refuses a branch that is not listed, keeping the checkout', async () => {
    const { link, switchBranch } = await setup()
    await link()

    await expect(switchBranch('--detach')).rejects.toThrow('Unknown branch "--detach".')
    await expect(switchBranch(['main'])).rejects.toThrow(/branch name is missing/)
    expect(repo.git('branch', '--show-current')).toBe('main')
  })

  it('says why git refused to switch, keeping the local changes', async () => {
    const { link, switchBranch } = await setup()
    await link()
    await writeFile(join(repo.dir, 'a.txt'), 'local edit\n')

    await expect(switchBranch('feature')).rejects.toThrow(/would be overwritten/)
    expect(await readFile(join(repo.dir, 'a.txt'), 'utf8')).toBe('local edit\n')
  })

  it('waits for the running reply before changing the branch', async () => {
    let finish!: () => void
    const { link, send, switchBranch, createBranch } = await setup(
      agent(new Promise((resolve) => (finish = resolve)))
    )
    await link()
    const turn = send()
    // A loaded machine runs git and the SDK slowly: wait as long as the approval tests do.
    await vi.waitFor(() => expect(existsSync(join(dataDirectory, 'claude'))).toBe(true), {
      timeout: 10_000
    })

    await expect(switchBranch('feature')).rejects.toThrow('Wait for the reply to finish.')
    await expect(createBranch('other')).rejects.toThrow('Wait for the reply to finish.')
    finish()
    await turn
    expect(repo.git('branch', '--show-current')).toBe('main')
  })

  it('refuses an invalid chat id and an unlinked chat', async () => {
    const { branches, switchBranch } = await setup()

    await expect(branches('../x')).rejects.toThrow(/the chat id is invalid/)
    await expect(switchBranch('feature')).rejects.toThrow(/Link a folder to the chat first/)
  })
})

describe('a chat in its own worktree', () => {
  it('creates a worktree from the current branch inside the plugin data directory', async () => {
    const { link, setMode } = await setup()
    await link()

    const linked = await setMode('worktree')

    expect(linked.folder).toBe(repo.dir)
    expect(linked.worktree).toMatchObject({ base: 'main', branch: expect.stringMatching(/^ai-chat\//) })
    expect(linked.worktree!.path.startsWith(join(dataDirectory, 'worktrees') + '/')).toBe(true)
    expect(gitSync(linked.worktree!.path, 'branch', '--show-current')).toBe(linked.worktree!.branch)
    expect(repo.git('branch', '--show-current')).toBe('main')
  })

  it('starts the worktree from the base branch the user picks', async () => {
    const { link, setMode } = await setup()
    await link()

    const { worktree } = await setMode('worktree', 'feature')

    expect(await readFile(join(worktree!.cwd, 'a.txt'), 'utf8')).toBe('feature\n')
  })

  it("runs the chat's turns in the worktree, and lists and creates branches there", async () => {
    const { link, setMode, send, options, branches, createBranch } = await setup()
    await link()
    const { worktree } = await setMode('worktree')

    await send()
    expect(options().cwd).toBe(worktree!.cwd)
    expect((await branches())?.current).toBe(worktree!.branch)

    await createBranch('from-worktree')
    expect(gitSync(worktree!.cwd, 'branch', '--show-current')).toBe('from-worktree')
    expect(repo.git('branch', '--show-current')).toBe('main')
  })

  it("lists the files a turn changed in the worktree, and their diff, leaving the checkout alone", async () => {
    const query = vi.fn<AgentQuery>(
      ({ options }) =>
        (async function* () {
          yield { type: 'system', subtype: 'init', session_id: SESSION } as AgentMessage
          await writeFile(join(options.cwd!, 'a.txt'), 'worktree\n')
          yield { type: 'result', subtype: 'success', is_error: false, result: 'Done' } as AgentMessage
        })() as unknown as ReturnType<AgentQuery>
    )
    const { ctx, link, setMode, send, call } = await setup(query)
    await link()
    await setMode('worktree')

    await send()

    const changed = ctx.pushed
      .map(({ data }) => (data as { event: { type: string } & Record<string, unknown> }).event)
      .find(({ type }) => type === 'files-changed')!
    expect(changed.files).toEqual([{ path: 'a.txt', additions: 1, deletions: 1 }])
    const diff = (await call('plugin:ai-chat:diff', { chatId: CHAT, from: changed.from, to: changed.to })) as string
    expect(diff).toMatch(/-main\n\+worktree\n/)
    expect(await readFile(join(repo.dir, 'a.txt'), 'utf8')).toBe('main\n')
  })

  it('offers the files of the worktree after @', async () => {
    const { link, setMode, call } = await setup()
    await link()
    const { worktree } = await setMode('worktree')
    await writeFile(join(worktree!.cwd, 'only-in-worktree.txt'), 'x\n')

    const found = (await call('plugin:ai-chat:search-entries', { chatId: CHAT, query: 'only-in' })) as { path: string }[]

    expect(found.map(({ path }) => path)).toEqual(['only-in-worktree.txt'])
  })

  it('maps a linked subfolder to the same subfolder of the worktree', async () => {
    const { link, setMode, send, options } = await setup()
    await link(join(repo.dir, 'pkg'))
    const { worktree } = await setMode('worktree')

    await send()

    expect(options().cwd).toBe(join(worktree!.path, 'pkg'))
  })

  it('saves the branch mode with the chat: it is back when the chat is reopened after a restart', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.link()
    const { worktree } = await first.setMode('worktree')
    await first.send()

    const query = agent()
    const second = await setup(query, storedValues)
    const reopened = (await second.call('plugin:ai-chat:open-chat', CHAT)) as { link?: ChatLink }
    await second.send()

    expect(reopened.link).toEqual({ folder: repo.dir, access: 'supervised', worktree })
    expect(second.options().cwd).toBe(worktree!.cwd)
  })

  it('keeps the worktree when the access mode changes', async () => {
    const { link, setMode, call } = await setup()
    await link()
    const { worktree } = await setMode('worktree')

    const linked = (await call('plugin:ai-chat:set-access', { chatId: CHAT, access: 'full-access' })) as ChatLink

    expect(linked.worktree).toEqual(worktree)
  })

  it('goes back to the current checkout before its first turn, removing the worktree', async () => {
    const { link, setMode, send, options } = await setup()
    await link()
    const { worktree } = await setMode('worktree')

    expect(await setMode('local')).toEqual({ folder: repo.dir, access: 'supervised' })
    await send()

    expect(existsSync(worktree!.path)).toBe(false)
    expect(repo.git('branch', '--list', worktree!.branch)).toBe('')
    expect(options().cwd).toBe(repo.dir)
  })

  it('keeps the branch mode once the chat has started', async () => {
    const { link, setMode, send } = await setup()
    await link()
    await send()

    await expect(setMode('worktree')).rejects.toThrow('Start a new chat to change the branch mode.')
  })

  it('refuses a base that is not a listed branch, an unknown mode and an unlinked chat', async () => {
    const { link, setMode } = await setup()
    await expect(setMode('worktree')).rejects.toThrow(/Link a folder to the chat first/)
    await link()

    await expect(setMode('worktree', '--detach')).rejects.toThrow('Unknown branch "--detach".')
    await expect(setMode('elsewhere')).rejects.toThrow(/the branch mode is unknown/)
    expect(existsSync(join(dataDirectory, 'worktrees'))).toBe(false)
  })

  it('needs a git repository', async () => {
    const plain = await mkdtemp(join(tmpdir(), 'ai-chat-workspace-plain-'))
    try {
      const { link, setMode } = await setup()
      await link(plain)

      await expect(setMode('worktree')).rejects.toThrow('A worktree needs a git repository.')
    } finally {
      await rm(plain, { recursive: true, force: true })
    }
  })

  it('refuses to link another folder while the chat works in its worktree', async () => {
    const { link, setMode } = await setup()
    await link()
    await setMode('worktree')

    await expect(link(repo.scratch)).rejects.toThrow(/works in its own worktree/)
  })

  it('removes the worktree with the chat, keeping a branch that has commits', async () => {
    const { link, setMode, send, call } = await setup()
    await link()
    const { worktree } = await setMode('worktree')
    await send()
    await writeFile(join(worktree!.cwd, 'a.txt'), 'work\n')
    gitSync(worktree!.cwd, 'commit', '-q', '-am', 'work')

    await call('plugin:ai-chat:delete-chat', CHAT)

    expect(existsSync(worktree!.path)).toBe(false)
    expect(repo.git('worktree', 'list')).not.toContain(worktree!.path)
    expect(repo.git('log', '-1', '--format=%s', worktree!.branch)).toBe('work')
  })

  it('ignores a saved worktree outside the plugin data directory', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.link()
    await first.send()
    const outside = await mkdtemp(join(repo.scratch, 'outside-'))
    await writeFile(join(outside, 'keep.txt'), 'keep\n')
    const index = storedValues.get('chats') as { chats: { link: ChatLink }[] }
    index.chats[0]!.link.worktree = {
      branch: 'ai-chat/00000000',
      base: 'main',
      commit: repo.git('rev-parse', 'main'),
      path: outside,
      cwd: outside
    }

    const query = agent()
    const second = await setup(query, storedValues)
    await second.send()
    await second.call('plugin:ai-chat:delete-chat', CHAT)

    expect(second.options().cwd).toBe(repo.dir)
    expect(existsSync(join(outside, 'keep.txt'))).toBe(true)
  })

  /**
   * Saves chat `CHAT` linked to the repository with `worktree` written into its index entry,
   * as an edited storage would, restarts the plugin, runs a turn and deletes the chat.
   */
  async function restartWithWorktree(worktree: (commit: string) => Record<string, unknown>) {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.link()
    await first.send()
    const index = storedValues.get('chats') as { chats: { link: Record<string, unknown> }[] }
    index.chats[0]!.link.worktree = worktree(repo.git('rev-parse', 'main'))
    const second = await setup(agent(), storedValues)
    await second.send()
    const cwd = second.options().cwd
    await second.call('plugin:ai-chat:delete-chat', CHAT)
    return cwd
  }

  it.each([
    ['not in a folder named after its repository', (base: string) => join(base, 'ai-chat-00000000')],
    ['in a folder not named after its branch', (base: string) => join(base, 'project', 'ai-chat-11111111')],
    ['below the folder of its branch', (base: string) => join(base, 'project', 'ai-chat-00000000', 'x')]
  ])('ignores a saved worktree %s', async (_shape, pathOf) => {
    const path = pathOf(join(dataDirectory, 'worktrees'))
    await mkdir(path, { recursive: true })
    await writeFile(join(path, 'keep.txt'), 'keep\n')

    const cwd = await restartWithWorktree((commit) => ({
      branch: 'ai-chat/00000000',
      base: 'main',
      commit,
      path,
      cwd: path
    }))

    expect(cwd).toBe(repo.dir)
    expect(existsSync(join(path, 'keep.txt'))).toBe(true)
  })

  it('ignores a saved worktree that a link leads out of the data directory', async () => {
    const outside = await mkdtemp(join(repo.scratch, 'outside-'))
    await mkdir(join(outside, 'ai-chat-00000000'))
    await writeFile(join(outside, 'ai-chat-00000000', 'keep.txt'), 'keep\n')
    await mkdir(join(dataDirectory, 'worktrees'), { recursive: true })
    await symlink(outside, join(dataDirectory, 'worktrees', 'project'))
    const path = join(dataDirectory, 'worktrees', 'project', 'ai-chat-00000000')

    const cwd = await restartWithWorktree((commit) => ({
      branch: 'ai-chat/00000000',
      base: 'main',
      commit,
      path,
      cwd: path
    }))

    expect(cwd).toBe(repo.dir)
    expect(existsSync(join(outside, 'ai-chat-00000000', 'keep.txt'))).toBe(true)
  })

  it("ignores a saved worktree that is another chat's", async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.link()
    const { worktree } = await first.setMode('worktree')
    await first.send()
    await first.link(repo.dir, 'chat-2')
    await first.send('Hi', 'chat-2')
    await writeFile(join(worktree!.cwd, 'work.txt'), 'work\n')
    const index = storedValues.get('chats') as { chats: { id: string; link: ChatLink }[] }
    index.chats.find(({ id }) => id === 'chat-2')!.link.worktree = { ...worktree! }

    const second = await setup(agent(), storedValues)
    await second.send('Hi', 'chat-2')
    await second.call('plugin:ai-chat:delete-chat', 'chat-2')

    expect(second.options().cwd).toBe(repo.dir)
    expect(existsSync(join(worktree!.cwd, 'work.txt'))).toBe(true)
  })

  it.each([
    ['a trailing slash', (path: string) => `${path}/`],
    ['a dot folder', (path: string) => `${dirname(path)}/./${basename(path)}`]
  ])("ignores a saved worktree that is another chat's, written with %s", async (_name, spell) => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.link()
    const { worktree } = await first.setMode('worktree')
    await first.send()
    await first.link(repo.dir, 'chat-2')
    await first.send('Hi', 'chat-2')
    await writeFile(join(worktree!.cwd, 'work.txt'), 'work\n')
    const index = storedValues.get('chats') as { chats: { id: string; link: ChatLink }[] }
    index.chats.find(({ id }) => id === 'chat-2')!.link.worktree = {
      ...worktree!,
      path: spell(worktree!.path),
      cwd: spell(worktree!.cwd)
    }

    const second = await setup(agent(), storedValues)
    await second.send('Hi', 'chat-2')
    await second.call('plugin:ai-chat:delete-chat', 'chat-2')

    expect(second.options().cwd).toBe(repo.dir)
    expect(existsSync(join(worktree!.cwd, 'work.txt'))).toBe(true)
  })

  it('keeps, at start, a saved worktree written with a trailing slash', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.link()
    const saved = (await first.setMode('worktree')).worktree!
    await first.send()
    const index = storedValues.get('chats') as { chats: { link: ChatLink }[] }
    index.chats[0]!.link.worktree = { ...saved, path: `${saved.path}/`, cwd: `${saved.cwd}/` }

    const second = await setup(agent(), storedValues)
    for (const hook of second.ctx.hooks.start) await hook()
    await second.send()

    expect(existsSync(saved.cwd)).toBe(true)
    expect(repo.git('worktree', 'list')).toContain(saved.path)
    expect(second.options().cwd).toBe(saved.cwd)
  })

  it('removes the worktree of a chat never sent when the app stops', async () => {
    const { ctx, link, setMode } = await setup()
    await link()
    const { worktree } = await setMode('worktree')

    for (const hook of ctx.hooks.stop) await hook()

    expect(existsSync(worktree!.path)).toBe(false)
    expect(repo.git('worktree', 'list')).not.toContain(worktree!.path)
    expect(repo.git('for-each-ref', '--format=%(refname:short)', 'refs/heads')).toBe('feature\nmain')
  })

  it("removes, at start, the plugin's worktrees no saved chat works in", async () => {
    const storedValues = new Map<string, unknown>()
    const first = await setup(agent(), storedValues)
    await first.link()
    const saved = (await first.setMode('worktree')).worktree!
    await first.send()
    await first.link(repo.dir, 'chat-2')
    // Left behind as if the app had crashed before chat-2 was sent.
    const orphan = (await first.setMode('worktree', undefined, 'chat-2')).worktree!
    const other = join(dataDirectory, 'worktrees', 'project', 'notes')
    await mkdir(other, { recursive: true })

    const second = await setup(agent(), storedValues)
    for (const hook of second.ctx.hooks.start) await hook()

    await vi.waitFor(() => expect(existsSync(orphan.path)).toBe(false), { timeout: 10_000 })
    expect(repo.git('worktree', 'list')).not.toContain(orphan.path)
    expect(existsSync(saved.cwd)).toBe(true)
    expect(repo.git('worktree', 'list')).toContain(saved.path)
    expect(existsSync(other)).toBe(true)
  })

  /** A folder picker that answers once `pick` is called, and whether it was opened. */
  function slowPicker() {
    let pick!: (folder: string | undefined) => void
    let opened!: () => void
    const isOpen = new Promise<void>((resolve) => (opened = resolve))
    const pickFolder = vi.fn(
      () =>
        new Promise<string | undefined>((resolve) => {
          pick = resolve
          opened()
        })
    )
    return { pickFolder, isOpen, pick: (folder: string | undefined) => pick(folder) }
  }

  it('drops a folder picked after the chat changed its branch mode, keeping its worktree', async () => {
    const picker = slowPicker()
    const { call, setMode } = await setup(agent(), new Map(), picker.pickFolder)
    // Linked first through the picker, then the picker is opened again.
    const linking = call('plugin:ai-chat:link-folder', CHAT)
    await picker.isOpen
    picker.pick(repo.dir)
    await linking
    const second = slowPicker()
    picker.pickFolder.mockImplementation(second.pickFolder)
    const relinking = call('plugin:ai-chat:link-folder', CHAT)
    await second.isOpen
    const { worktree } = await setMode('worktree')
    second.pick(repo.scratch)

    expect(await relinking).toBeNull()
    expect(await call('plugin:ai-chat:branches', CHAT)).toMatchObject({ current: worktree!.branch })
    expect(existsSync(worktree!.path)).toBe(true)
  })

  it('drops a folder picked after the chat was deleted', async () => {
    const picker = slowPicker()
    const { call, send, options } = await setup(agent(), new Map(), picker.pickFolder)
    await send()
    const linking = call('plugin:ai-chat:link-folder', CHAT)
    await picker.isOpen
    await call('plugin:ai-chat:delete-chat', CHAT)
    picker.pick(repo.dir)

    expect(await linking).toBeNull()
    await send()
    expect(options(1).cwd).toBe(join(dataDirectory, 'chats', CHAT))
  })

  it('marks the saved chats that work in a worktree of their own', async () => {
    const { call, link, setMode, send } = await setup()
    await link()
    await setMode('worktree')
    await send()
    await link(repo.dir, 'chat-2')
    await send('Hi', 'chat-2')

    const chats = (await call('plugin:ai-chat:chats')) as Record<string, unknown>[]
    expect(chats.find(({ id }) => id === CHAT)).toMatchObject({ worktree: true })
    expect(chats.find(({ id }) => id === 'chat-2')).not.toHaveProperty('worktree')
  })
})
