import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'

// The module is exercised without a running Nuxt: `nuxt/kit` is faked so the test sees
// exactly what the plugin registers.
const kit = vi.hoisted(() => ({
  addServerHandler: vi.fn(),
  addComponentsDir: vi.fn(),
  addImportsDir: vi.fn(),
  extendPages: vi.fn()
}))

vi.mock('nuxt/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('nuxt/kit')>()),
  ...kit
}))

const { default: aiChat } = await import('./module')
const { default: register } = await import('./main')

const hook = vi.fn()
let nuxt: Nuxt

beforeEach(() => {
  for (const mock of [...Object.values(kit), hook]) mock.mockReset()
  nuxt = { options: {}, hook } as unknown as Nuxt
})

const exists = (path: unknown) => existsSync(String(path))

/** What the module passed to its `name` hook, given a list to fill. */
async function collect<T>(name: string): Promise<T[]> {
  const call = hook.mock.calls.find(([hookName]) => hookName === name)
  if (!call) throw new Error(`the module did not hook ${name}`)
  const list: T[] = []
  await call[1](list)
  return list
}

describe('ai-chat plugin module', () => {
  it('is named after its id', async () => {
    expect(await aiChat.getMeta?.()).toMatchObject({ name: '@nuxtbuilder/plugin-ai-chat' })
  })

  it('adds the chat page at /ai-chat, backed by a file that exists', async () => {
    await aiChat({}, nuxt)

    expect(kit.extendPages).toHaveBeenCalledOnce()
    const pages: NuxtPage[] = []
    kit.extendPages.mock.calls[0]![0](pages)
    expect(pages).toEqual([{ name: 'ai-chat', path: '/ai-chat', file: expect.any(String) }])
    expect(exists(pages[0]!.file)).toBe(true)
  })

  it('adds no chat page with `page: false`, keeping the Settings page', async () => {
    await aiChat({ page: false }, nuxt)

    expect(kit.extendPages).not.toHaveBeenCalled()
    expect(await collect('desktop:settings-pages')).toHaveLength(1)
    expect(hook.mock.calls.map(([name]) => name)).not.toContain('desktop:nav-items')
  })

  it("adds the app's assistant panel, Claude, backed by a component file that exists", async () => {
    await aiChat({}, nuxt)

    const panels = await collect<{ id: string; component: string }>('desktop:assistant-panels')
    expect(panels).toEqual([
      {
        id: 'ai-chat',
        label: 'Claude',
        icon: 'i-lucide-sparkles',
        component: expect.stringMatching(/AssistantPanel\.vue$/)
      }
    ])
    expect(exists(panels[0]!.component)).toBe(true)
  })

  // An app may want another plugin's panel, or none.
  it('adds no assistant panel with `panel: false`', async () => {
    await aiChat({ panel: false }, nuxt)
    expect(hook.mock.calls.map(([name]) => name)).not.toContain('desktop:assistant-panels')
  })

  it('adds a Chat nav item linking to the chat page', async () => {
    await aiChat({}, nuxt)

    expect(await collect('desktop:nav-items')).toEqual([
      { id: 'ai-chat', label: 'Chat', icon: 'i-lucide-message-circle', to: '/ai-chat' }
    ])
  })

  it('adds its own Settings page, Claude, backed by a component file that exists', async () => {
    await aiChat({}, nuxt)

    const pages = await collect<{ id: string; component: string }>('desktop:settings-pages')
    expect(pages).toEqual([
      {
        id: 'ai-chat',
        label: 'Claude',
        icon: 'i-lucide-message-circle',
        component: expect.stringMatching(/SettingsPage\.vue$/)
      }
    ])
    expect(exists(pages[0]!.component)).toBe(true)
    expect(hook.mock.calls.map(([name]) => name)).not.toContain('desktop:general-settings-sections')
  })

  it('contributes a main module that exists, with the API key, chat, ask, history, link, approval, mention, branch and remote server channels', async () => {
    await aiChat({}, nuxt)

    expect(await collect('desktop:main-contributions')).toEqual([
      {
        id: 'ai-chat',
        entry: fileURLToPath(new URL('./main.ts', import.meta.url)),
        channels: [
          'plugin:ai-chat:api-key',
          'plugin:ai-chat:set-api-key',
          'plugin:ai-chat:remove-api-key',
          'plugin:ai-chat:send',
          'plugin:ai-chat:stop',
          'plugin:ai-chat:event',
          'plugin:ai-chat:ask',
          'plugin:ai-chat:chats',
          'plugin:ai-chat:open-chat',
          'plugin:ai-chat:delete-chat',
          'plugin:ai-chat:models',
          'plugin:ai-chat:model-settings',
          'plugin:ai-chat:set-model-settings',
          'plugin:ai-chat:link-folder',
          'plugin:ai-chat:set-access',
          'plugin:ai-chat:approve',
          'plugin:ai-chat:answer',
          'plugin:ai-chat:search-entries',
          'plugin:ai-chat:describe-dropped',
          'plugin:ai-chat:branches',
          'plugin:ai-chat:switch-branch',
          'plugin:ai-chat:create-branch',
          'plugin:ai-chat:set-branch-mode',
          'plugin:ai-chat:diff',
          'plugin:ai-chat:remote-servers',
          'plugin:ai-chat:save-remote-server',
          'plugin:ai-chat:remove-remote-server'
        ],
        // The plugin's options, with their defaults, as the main module gets them.
        options: { page: true, panel: true }
      }
    ])
  })

  it('declares every channel its main module handles, plus the channel it pushes on', async () => {
    await aiChat({}, nuxt)
    const [contribution] = await collect<{ channels: string[] }>('desktop:main-contributions')
    const ctx = fakeDesktopMainContext()
    await register(ctx)

    expect([...ctx.handlers.keys(), 'plugin:ai-chat:event'].sort()).toEqual(
      [...contribution!.channels].sort()
    )
  })
})
