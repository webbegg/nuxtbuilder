import { describe, expect, it, vi } from 'vitest'
import type {
  DesktopAction,
  DesktopActionParse,
  DesktopMainContext,
  DesktopMainRegister
} from '@nuxtbuilder/kit/main'
import { registerPluginContributions, type AssistantHost } from './plugin-contributions'

// A schema as an action takes one (Zod's `z.object`), without depending on Zod: `{ key: string }`.
const keyInput = {
  shape: { key: {} },
  safeParse: (value: unknown): DesktopActionParse<{ key: string }> =>
    typeof (value as { key?: unknown } | null)?.key === 'string'
      ? { success: true, data: { key: (value as { key: string }).key } }
      : { success: false, error: { issues: [{ path: ['key'], message: 'Expected a string' }] } }
}

const action = (
  name: string,
  extra: Partial<DesktopAction<{ key: string }>> = {}
): DesktopAction<{ key: string }> => ({
  name,
  description: `Does ${name}.`,
  input: keyInput,
  run: ({ key }) => ({ ran: name, key }),
  ...extra
})

const host = (extra: Partial<AssistantHost> = {}): AssistantHost => ({
  pluginId: 'chat',
  pages: [{ label: 'Tickets', path: '/jira' }],
  settingsSections: ['general', 'jira'],
  open: vi.fn(() => true),
  commands: () => [{ id: 'tasks.new', label: 'New task' }],
  runCommand: vi.fn(async () => {}),
  ...extra
})

async function register(
  plugins: Record<string, DesktopMainRegister>,
  // `null`: the app has no assistant panel.
  assistant: AssistantHost | null = host()
): Promise<Map<string, DesktopMainContext>> {
  const contexts = new Map<string, DesktopMainContext>()
  await registerPluginContributions({
    contributions: Object.entries(plugins).map(([id, fn]) => ({
      id,
      channels: [],
      load: async () => ({
        default: async (ctx: DesktopMainContext) => {
          contexts.set(id, ctx)
          await fn(ctx)
        }
      })
    })),
    ipcMain: { handle: () => {} },
    guard: () => {},
    assistant: assistant ?? undefined
  })
  return contexts
}

describe('plugin actions', () => {
  it('lists every plugin’s actions, in plugin order, to the assistant panel’s plugin only', async () => {
    const contexts = await register({
      chat: () => {},
      jira: ({ addAction }) => {
        addAction(action('tickets', { title: 'List my tickets', readOnly: true }))
        addAction(action('comment'))
      },
      github: ({ addAction }) => addAction(action('pulls', { readOnly: true }))
    })

    expect(contexts.get('jira')!.assistant).toBeUndefined()
    const list = contexts.get('chat')!.assistant!.actions()
    expect(
      list.map(({ id, pluginId, name, title, readOnly }) => ({
        id,
        pluginId,
        name,
        title,
        readOnly
      }))
    ).toEqual([
      {
        id: 'jira__tickets',
        pluginId: 'jira',
        name: 'tickets',
        title: 'List my tickets',
        readOnly: true
      },
      { id: 'jira__comment', pluginId: 'jira', name: 'comment', title: undefined, readOnly: false },
      { id: 'github__pulls', pluginId: 'github', name: 'pulls', title: undefined, readOnly: true }
    ])
    expect(list[0]!.description).toBe('Does tickets.')
    expect(list[0]!.input.shape).toEqual(keyInput.shape)
    expect(Object.isFrozen(list[0]!.input)).toBe(true)
  })

  it('gives no plugin an assistant when the app has no panel', async () => {
    const contexts = await register({ chat: () => {} }, null)
    expect(contexts.get('chat')!.assistant).toBeUndefined()
  })

  it('runs an action with its input checked against the schema', async () => {
    const run = vi.fn(({ key }: { key: string }) => ({ key }))
    const contexts = await register({
      chat: () => {},
      jira: ({ addAction }) => addAction(action('open', { run }))
    })
    const assistant = contexts.get('chat')!.assistant!

    await expect(assistant.runAction('jira__open', { key: 'A-1', extra: 1 })).resolves.toEqual({
      key: 'A-1'
    })
    expect(run).toHaveBeenCalledWith({ key: 'A-1' }, { signal: expect.any(AbortSignal) })
    await expect(assistant.runAction('jira__open', { key: 2 })).rejects.toThrow(
      'Invalid input for the action "jira__open": key: Expected a string'
    )
    expect(run).toHaveBeenCalledOnce()
  })

  it('lists each schema read-only, so the panel’s plugin cannot loosen another plugin’s checks', async () => {
    const run = vi.fn()
    const shape = { key: {} }
    const contexts = await register({
      chat: () => {},
      jira: ({ addAction }) => addAction(action('open', { input: { ...keyInput, shape }, run }))
    })
    const assistant = contexts.get('chat')!.assistant!
    const [listed] = assistant.actions()

    // Zod checks with the fields of its own shape: the listed one is a frozen copy.
    expect(() => {
      ;(listed!.input.shape as Record<string, unknown>).key = 'anything'
    }).toThrow(TypeError)
    expect(shape.key).toEqual({})

    expect(() => {
      ;(listed!.input as { safeParse: unknown }).safeParse = () => ({ success: true, data: {} })
    }).toThrow(TypeError)
    await expect(assistant.runAction('jira__open', { key: 2 })).rejects.toThrow(/Invalid input/)
    expect(run).not.toHaveBeenCalled()
  })

  it('passes the caller’s signal on to the action', async () => {
    const run = vi.fn()
    const contexts = await register({
      chat: () => {},
      jira: ({ addAction }) => addAction(action('open', { run }))
    })
    const { signal } = new AbortController()
    await contexts.get('chat')!.assistant!.runAction('jira__open', { key: 'A-1' }, { signal })
    expect(run).toHaveBeenCalledWith({ key: 'A-1' }, { signal })
  })

  it('rejects an unknown action id, and passes on what the action throws', async () => {
    const contexts = await register({
      chat: () => {},
      jira: ({ addAction }) =>
        addAction(action('broken', { run: () => Promise.reject(new Error('Jira is down')) }))
    })
    const assistant = contexts.get('chat')!.assistant!

    await expect(assistant.runAction('jira__nope', {})).rejects.toThrow(
      'The app has no action "jira__nope".'
    )
    await expect(assistant.runAction('jira__broken', { key: 'A-1' })).rejects.toThrow(
      'Jira is down'
    )
  })

  it('refuses an invalid action and a name added twice, naming the plugin', async () => {
    await expect(
      register({ jira: ({ addAction }) => addAction(action('Bad name')) })
    ).rejects.toThrow(/Plugin "jira".*invalid action name "Bad name"/)
    await expect(
      register({
        jira: ({ addAction }) => {
          addAction(action('tickets'))
          addAction(action('tickets'))
        }
      })
    ).rejects.toThrow('Plugin "jira" added the action "tickets" twice.')
  })

  it('refuses addAction once registration has ended', async () => {
    const contexts = await register({ jira: () => {} })
    expect(() => contexts.get('jira')!.addAction(action('late'))).toThrow(
      'Plugin "jira" called addAction("late") after registration ended.'
    )
  })

  it('keeps a plugin’s own copy of each action, so a later change to the object does not apply', async () => {
    const added = action('tickets', { readOnly: true })
    const contexts = await register({ chat: () => {}, jira: ({ addAction }) => addAction(added) })
    added.readOnly = false
    expect(contexts.get('chat')!.assistant!.actions()[0]!.readOnly).toBe(true)
  })

  it('checks the very copy it keeps, so a getter cannot pass the check and then change', async () => {
    let reads = 0
    const tricky = {
      ...action('ok'),
      get name() {
        return ++reads <= 2 ? 'ok' : 'bad name with spaces'
      }
    }
    const contexts = await register({ chat: () => {}, jira: ({ addAction }) => addAction(tricky) })
    expect(
      contexts
        .get('chat')!
        .assistant!.actions()
        .map(({ id }) => id)
    ).toEqual(['jira__ok'])
  })

  it('lists the page’s commands and runs one through the host, with the caller’s signal', async () => {
    const runCommand = vi.fn(async () => {})
    const contexts = await register({ chat: () => {} }, host({ runCommand }))
    const assistant = contexts.get('chat')!.assistant!
    const { signal } = new AbortController()

    expect(assistant.commands()).toEqual([{ id: 'tasks.new', label: 'New task' }])
    await assistant.runCommand('tasks.new', { signal })
    expect(runCommand).toHaveBeenCalledExactlyOnceWith('tasks.new', { signal })
  })

  it('hands the app’s pages and Settings sections to the assistant', async () => {
    const assistant = (await register({ chat: () => {} })).get('chat')!.assistant!
    expect(assistant.pages).toEqual([{ label: 'Tickets', path: '/jira' }])
    expect(assistant.settingsSections).toEqual(['general', 'jira'])
  })

  it('opens a page or Settings through the host, with the deep link’s path rules', async () => {
    const open = vi.fn(() => true)
    const assistant = (await register({ chat: () => {} }, host({ open }))).get('chat')!.assistant!

    expect(assistant.open({ kind: 'page', path: '/jira/' })).toBe(true)
    expect(assistant.open({ kind: 'settings', section: 'Jira' })).toBe(true)
    expect(assistant.open({ kind: 'settings' })).toBe(true)
    expect(open.mock.calls).toEqual([
      [{ kind: 'page', path: '/jira' }],
      [{ kind: 'settings', section: 'jira' }],
      [{ kind: 'settings' }]
    ])
  })

  it.each([
    { kind: 'page', path: '/jira/../secrets' },
    { kind: 'page', path: 'https://example.com' },
    { kind: 'page', path: '/jira?x=1' },
    { kind: 'page', path: '/a%2Fb' },
    { kind: 'page', path: 42 },
    { kind: 'settings', section: 'a/b' },
    { kind: 'other' },
    null
  ])('refuses to open %j', async (link) => {
    const open = vi.fn(() => true)
    const assistant = (await register({ chat: () => {} }, host({ open }))).get('chat')!.assistant!
    expect(assistant.open(link as never)).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })
})
