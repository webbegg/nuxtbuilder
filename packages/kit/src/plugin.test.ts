import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt } from '@nuxt/schema'

const kit = vi.hoisted(() => ({
  addServerHandler: vi.fn(),
  addComponentsDir: vi.fn(),
  extendPages: vi.fn()
}))

vi.mock('nuxt/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('nuxt/kit')>()),
  addServerHandler: kit.addServerHandler,
  addComponentsDir: kit.addComponentsDir,
  extendPages: kit.extendPages
}))

const { defineDesktopPlugin } = await import('./plugin')

const PLUGIN_URL = 'file:///plugins/my-notes/index.ts'

function fakeNuxt(options: Record<string, unknown> = {}) {
  const hook = vi.fn()
  const nuxt = { options, hook } as unknown as Nuxt
  return { nuxt, hook }
}

beforeEach(() => {
  kit.addServerHandler.mockReset()
  kit.addComponentsDir.mockReset()
  kit.extendPages.mockReset()
})

describe('defineDesktopPlugin definition', () => {
  it('defaults the module name and config key from the id', async () => {
    const plugin = defineDesktopPlugin({ meta: { id: 'my-notes' } })
    expect(await plugin.getMeta?.()).toMatchObject({
      name: '@nuxtbuilder/plugin-my-notes',
      configKey: 'myNotes'
    })
  })

  it('honours explicit name, version and configKey', async () => {
    const plugin = defineDesktopPlugin({
      meta: { id: 'my-notes', name: 'custom-name', version: '1.2.3', configKey: 'notes' }
    })
    expect(await plugin.getMeta?.()).toMatchObject({
      name: 'custom-name',
      version: '1.2.3',
      configKey: 'notes'
    })
  })

  it('does not leak meta.url into the module meta', async () => {
    const plugin = defineDesktopPlugin({ meta: { id: 'my-notes', url: PLUGIN_URL } })
    expect(await plugin.getMeta?.()).not.toHaveProperty('url')
  })

  it('throws at definition time for an invalid id, naming the plugin', () => {
    expect(() => defineDesktopPlugin({ meta: { id: 'My_Notes' } })).toThrowError(
      /Invalid desktop plugin id "My_Notes"/
    )
  })

  it('throws at definition time for invalid main channels', () => {
    expect(() =>
      defineDesktopPlugin({
        meta: { id: 'hello' },
        main: { entry: '/m.ts', channels: ['plugin:other:ping'] }
      })
    ).toThrowError(/"hello".*"plugin:other:ping"/)
  })

  it('passes defaults and moduleDependencies through to the module', async () => {
    const plugin = defineDesktopPlugin<{ greeting: string }>({
      meta: { id: 'hello' },
      defaults: { greeting: 'hi' },
      moduleDependencies: { '@nuxt/ui': { optional: true } }
    })
    const { nuxt } = fakeNuxt()
    expect(await plugin.getOptions?.({}, nuxt)).toEqual({ greeting: 'hi' })
    expect(await plugin.getModuleDependencies?.(nuxt)).toEqual({ '@nuxt/ui': { optional: true } })
  })
})

describe('defineDesktopPlugin setup', () => {
  it('calls setup with options, nuxt and a namespace context', async () => {
    const setup = vi.fn()
    const plugin = defineDesktopPlugin<{ greeting: string }>({
      meta: { id: 'my-notes', url: PLUGIN_URL },
      defaults: { greeting: 'hi' },
      setup
    })
    const { nuxt } = fakeNuxt({ myNotes: { greeting: 'hello' } })

    await plugin({} as { greeting: string }, nuxt)

    expect(setup).toHaveBeenCalledTimes(1)
    const [options, receivedNuxt, ctx] = setup.mock.calls[0]!
    expect(options).toEqual({ greeting: 'hello' })
    expect(receivedNuxt).toBe(nuxt)
    expect(ctx).toMatchObject({
      id: 'my-notes',
      apiPrefix: '/api/_my-notes/',
      pagePrefix: '/my-notes/',
      componentPrefix: 'MyNotes'
    })
    expect(ctx.channel('save')).toBe('plugin:my-notes:save')
    expect(() => ctx.channel('Bad')).toThrowError(/channel name/)
    expect(ctx.resolve('./runtime/pages/Index.vue')).toBe(
      '/plugins/my-notes/runtime/pages/Index.vue'
    )
  })

  it('exposes the effective config key on the context when meta.configKey is set', async () => {
    const setup = vi.fn()
    const plugin = defineDesktopPlugin({ meta: { id: 'my-notes', configKey: 'notes' }, setup })

    await plugin({}, fakeNuxt().nuxt)

    expect(setup.mock.calls[0]![2].configKey).toBe('notes')
  })

  it('throws a clear error when ctx.resolve is used without meta.url', async () => {
    let resolveError: unknown
    const plugin = defineDesktopPlugin({
      meta: { id: 'hello' },
      setup(_options, _nuxt, ctx) {
        try {
          ctx.resolve('./x')
        } catch (error) {
          resolveError = error
        }
      }
    })

    await plugin({}, fakeNuxt().nuxt)

    expect(resolveError).toBeInstanceOf(Error)
    expect((resolveError as Error).message).toMatch(/"hello".*meta\.url/)
  })

  it('registers the main contribution on the hook when main is set', async () => {
    const plugin = defineDesktopPlugin({
      meta: { id: 'hello', url: 'file:///plugins/hello/index.ts' },
      main: { entry: './main.ts', channels: ['plugin:hello:ping'] }
    })
    const { nuxt, hook } = fakeNuxt()

    await plugin({}, nuxt)

    expect(hook).toHaveBeenCalledWith('desktop:main-contributions', expect.any(Function))
    const list: unknown[] = []
    // The first hook, as a plugin's own tests read it.
    await hook.mock.calls[0]![1](list)
    expect(list).toEqual([
      { id: 'hello', entry: '/plugins/hello/main.ts', channels: ['plugin:hello:ping'] }
    ])
  })

  it("carries the plugin's resolved options on the main contribution", async () => {
    const plugin = defineDesktopPlugin<{ clientId?: string, retries?: number }>({
      meta: { id: 'hello', url: 'file:///plugins/hello/index.ts' },
      defaults: { retries: 3 },
      main: { entry: './main.ts', channels: ['plugin:hello:ping'] }
    })
    const { nuxt, hook } = fakeNuxt({ hello: { clientId: 'from-the-app' } })

    await plugin({}, nuxt)

    const list: Array<{ options?: unknown }> = []
    await hook.mock.calls.find(([name]) => name === 'desktop:main-contributions')![1](list)
    expect(list[0]!.options).toEqual({ clientId: 'from-the-app', retries: 3 })
  })

  it('declares its id on the desktop:plugins hook, with or without main code', async () => {
    const plugin = defineDesktopPlugin({ meta: { id: 'hello', url: PLUGIN_URL } })
    const { nuxt, hook } = fakeNuxt()

    await plugin({}, nuxt)

    const ids: string[] = []
    await hook.mock.calls.find(([name]) => name === 'desktop:plugins')![1](ids)
    expect(ids).toEqual(['hello'])
  })

  it('does not register the main hook when main is omitted', async () => {
    const plugin = defineDesktopPlugin({ meta: { id: 'hello', url: PLUGIN_URL } })
    const { nuxt, hook } = fakeNuxt()

    await plugin({}, nuxt)

    expect(hook).not.toHaveBeenCalledWith('desktop:main-contributions', expect.anything())
  })

  it("contributes the plugin's own directory as a Tailwind source", async () => {
    const plugin = defineDesktopPlugin({ meta: { id: 'my-notes', url: PLUGIN_URL } })
    const { nuxt, hook } = fakeNuxt()

    await plugin({}, nuxt)

    expect(hook).toHaveBeenCalledWith('desktop:tailwind-sources', expect.any(Function))
    const sources: string[] = []
    await hook.mock.calls.find(([name]) => name === 'desktop:tailwind-sources')![1](sources)
    expect(sources).toEqual(['/plugins/my-notes'])
  })

  it("adds the plugin's runtime to the app's typecheck, relative to the build directory", async () => {
    const plugin = defineDesktopPlugin({ meta: { id: 'my-notes', url: PLUGIN_URL } })
    const { nuxt, hook } = fakeNuxt()
    ;(nuxt.options as { buildDir?: string }).buildDir = '/apps/notes/.nuxt'

    await plugin({}, nuxt)

    const tsConfig: { include: string[]; exclude?: string[] } = { include: ['./nuxt.d.ts'] }
    await hook.mock.calls.find(([name]) => name === 'prepare:types')![1]({ tsConfig })
    expect(tsConfig.exclude).toEqual(['../../../plugins/my-notes/runtime/server'])
    expect(tsConfig.include).toEqual([
      './nuxt.d.ts',
      '../../../plugins/my-notes/runtime/**/*',
      '../../../plugins/my-notes/runtime/**/*.vue'
    ])
  })

  it('contributes no Tailwind source without meta.url', async () => {
    const plugin = defineDesktopPlugin({ meta: { id: 'hello' } })
    const { nuxt, hook } = fakeNuxt()

    await plugin({}, nuxt)

    expect(hook).not.toHaveBeenCalledWith('desktop:tailwind-sources', expect.anything())
    expect(hook).not.toHaveBeenCalledWith('prepare:types', expect.anything())
  })
})

describe('plugin context wrappers', () => {
  async function runSetup(
    use: (ctx: Parameters<NonNullable<Parameters<typeof defineDesktopPlugin>[0]['setup']>>[2]) => void
  ) {
    const plugin = defineDesktopPlugin({
      meta: { id: 'my-notes', url: PLUGIN_URL },
      setup: (_options, _nuxt, ctx) => use(ctx)
    })
    await plugin({}, fakeNuxt().nuxt)
  }

  it('addServerRoute registers a handler under the api prefix', async () => {
    await runSetup((ctx) => {
      ctx.addServerRoute('/api/_my-notes/list', './runtime/server/list')
      ctx.addServerRoute('/api/_my-notes/save', '/abs/save', { method: 'post' })
    })

    expect(kit.addServerHandler).toHaveBeenNthCalledWith(1, {
      route: '/api/_my-notes/list',
      handler: '/plugins/my-notes/runtime/server/list'
    })
    expect(kit.addServerHandler).toHaveBeenNthCalledWith(2, {
      route: '/api/_my-notes/save',
      method: 'post',
      handler: '/abs/save'
    })
  })

  it.each(['/api/other/list', '/api/_my-notes', '/api/_my-notesx/list', '/api/_my-notes/../x'])(
    'addServerRoute rejects %s',
    async (route) => {
      await expect(
        runSetup((ctx) => ctx.addServerRoute(route, '/abs/handler'))
      ).rejects.toThrowError(/"my-notes".*\/api\/_my-notes\//)
      expect(kit.addServerHandler).not.toHaveBeenCalled()
    }
  )

  it('addComponentsDir applies the component prefix', async () => {
    await runSetup((ctx) => ctx.addComponentsDir('./runtime/components'))

    expect(kit.addComponentsDir).toHaveBeenCalledWith({
      path: '/plugins/my-notes/runtime/components',
      prefix: 'MyNotes'
    })
  })
})

describe('plugin context: Settings → General sections', () => {
  async function sectionsOf(
    use: (ctx: Parameters<NonNullable<Parameters<typeof defineDesktopPlugin>[0]['setup']>>[2]) => void
  ) {
    const plugin = defineDesktopPlugin({
      meta: { id: 'my-notes', url: PLUGIN_URL },
      setup: (_options, _nuxt, ctx) => use(ctx)
    })
    const { nuxt, hook } = fakeNuxt()
    await plugin({}, nuxt)
    const sections: unknown[] = []
    for (const [name, listener] of hook.mock.calls) {
      if (name === 'desktop:general-settings-sections') await listener(sections)
    }
    return sections
  }

  it('contributes components, in call order, tagged with the plugin id', async () => {
    const sections = await sectionsOf((ctx) => {
      ctx.addGeneralSettingsSection('./runtime/settings/Account.vue')
      ctx.addGeneralSettingsSection('/abs/Sync.vue')
    })
    expect(sections).toEqual([
      { id: 'my-notes', component: '/plugins/my-notes/runtime/settings/Account.vue' },
      { id: 'my-notes', component: '/abs/Sync.vue' }
    ])
  })

  it('contributes nothing when the plugin adds no section', async () => {
    expect(await sectionsOf(() => {})).toEqual([])
  })

  it('rejects an empty component path, naming the plugin', async () => {
    await expect(sectionsOf((ctx) => ctx.addGeneralSettingsSection(''))).rejects.toThrowError(
      /"my-notes".*component/
    )
  })

  it('contributes to the Settings section it names', async () => {
    const sections = await sectionsOf((ctx) => {
      ctx.addSettingsSection('integrations', './runtime/settings/Connection.vue')
      ctx.addSettingsSection('notifications', '/abs/Alerts.vue')
      ctx.addSettingsSection('general', '/abs/General.vue')
    })
    expect(sections).toEqual([
      { id: 'my-notes', component: '/plugins/my-notes/runtime/settings/Connection.vue', section: 'integrations' },
      { id: 'my-notes', component: '/abs/Alerts.vue', section: 'notifications' },
      { id: 'my-notes', component: '/abs/General.vue', section: 'general' }
    ])
  })

  it('rejects a Settings section plugins cannot add to, naming the plugin', async () => {
    await expect(
      sectionsOf((ctx) => ctx.addSettingsSection('appearance' as never, '/abs/Theme.vue'))
    ).rejects.toThrowError(/"my-notes".*"appearance".*general, integrations, notifications/)
  })

  it('rejects an empty component path in a named section, naming the plugin', async () => {
    await expect(sectionsOf((ctx) => ctx.addSettingsSection('integrations', ''))).rejects.toThrowError(
      /"my-notes".*component/
    )
  })
})

describe('plugin context: Settings page', () => {
  async function pagesOf(
    use: (ctx: Parameters<NonNullable<Parameters<typeof defineDesktopPlugin>[0]['setup']>>[2]) => void
  ) {
    const plugin = defineDesktopPlugin({
      meta: { id: 'my-notes', url: PLUGIN_URL },
      setup: (_options, _nuxt, ctx) => use(ctx)
    })
    const { nuxt, hook } = fakeNuxt()
    await plugin({}, nuxt)
    const pages: unknown[] = []
    for (const [name, listener] of hook.mock.calls) {
      if (name === 'desktop:settings-pages') await listener(pages)
    }
    return pages
  }

  it("adds the plugin's own Settings section, named after the plugin, its component resolved", async () => {
    expect(
      await pagesOf((ctx) => ctx.addSettingsPage({ label: ' Notes ', icon: 'i-lucide-notebook' }, './Settings.vue'))
    ).toEqual([
      { id: 'my-notes', label: 'Notes', icon: 'i-lucide-notebook', component: '/plugins/my-notes/Settings.vue' }
    ])
  })

  it('contributes nothing when the plugin adds no page', async () => {
    expect(await pagesOf(() => {})).toEqual([])
  })

  it('allows one page per plugin, naming the plugin', async () => {
    await expect(
      pagesOf((ctx) => {
        ctx.addSettingsPage({ label: 'Notes' }, '/abs/A.vue')
        ctx.addSettingsPage({ label: 'More' }, '/abs/B.vue')
      })
    ).rejects.toThrowError(/"my-notes".*one Settings page/)
  })

  it('rejects an empty label, a non-string icon or no component, naming the plugin', async () => {
    await expect(pagesOf((ctx) => ctx.addSettingsPage({ label: ' ' }, '/abs/A.vue'))).rejects.toThrowError(
      /"my-notes".*label/
    )
    await expect(
      pagesOf((ctx) => ctx.addSettingsPage({ label: 'Notes', icon: 1 as never }, '/abs/A.vue'))
    ).rejects.toThrowError(/"my-notes".*icon/)
    await expect(pagesOf((ctx) => ctx.addSettingsPage({ label: 'Notes' }, ''))).rejects.toThrowError(
      /"my-notes".*component/
    )
    await expect(pagesOf((ctx) => ctx.addSettingsPage(undefined as never, '/abs/A.vue'))).rejects.toThrowError(
      /"my-notes".*label/
    )
  })
})

describe('plugin context: assistant panel', () => {
  async function panelsOf(
    use: (ctx: Parameters<NonNullable<Parameters<typeof defineDesktopPlugin>[0]['setup']>>[2]) => void
  ) {
    const plugin = defineDesktopPlugin({
      meta: { id: 'my-notes', url: PLUGIN_URL },
      setup: (_options, _nuxt, ctx) => use(ctx)
    })
    const { nuxt, hook } = fakeNuxt()
    await plugin({}, nuxt)
    const panels: unknown[] = []
    for (const [name, listener] of hook.mock.calls) {
      if (name === 'desktop:assistant-panels') await listener(panels)
    }
    return panels
  }

  it('adds the app\'s assistant panel, tagged with the plugin id, its component resolved', async () => {
    expect(
      await panelsOf((ctx) => ctx.addAssistantPanel({ label: ' Claude ', icon: 'i-lucide-sparkles' }, './Panel.vue'))
    ).toEqual([{ id: 'my-notes', label: 'Claude', icon: 'i-lucide-sparkles', component: '/plugins/my-notes/Panel.vue' }])
  })

  it('contributes nothing when the plugin adds no panel', async () => {
    expect(await panelsOf(() => {})).toEqual([])
  })

  it('allows one panel per plugin, naming the plugin', async () => {
    await expect(
      panelsOf((ctx) => {
        ctx.addAssistantPanel({ label: 'A' }, '/abs/A.vue')
        ctx.addAssistantPanel({ label: 'B' }, '/abs/B.vue')
      })
    ).rejects.toThrowError(/"my-notes".*one assistant panel/)
  })

  it('rejects an empty label, a non-string icon or no component, naming the plugin', async () => {
    await expect(panelsOf((ctx) => ctx.addAssistantPanel({ label: '' }, '/abs/A.vue'))).rejects.toThrowError(
      /"my-notes".*label/
    )
    await expect(
      panelsOf((ctx) => ctx.addAssistantPanel({ label: 'A', icon: 2 as never }, '/abs/A.vue'))
    ).rejects.toThrowError(/"my-notes".*icon/)
    await expect(panelsOf((ctx) => ctx.addAssistantPanel({ label: 'A' }, ''))).rejects.toThrowError(
      /"my-notes".*component/
    )
  })
})

describe('plugin context: sidebar navigation items', () => {
  async function navItemsOf(
    use: (ctx: Parameters<NonNullable<Parameters<typeof defineDesktopPlugin>[0]['setup']>>[2]) => void
  ) {
    const plugin = defineDesktopPlugin({
      meta: { id: 'my-notes', url: PLUGIN_URL },
      setup: (_options, _nuxt, ctx) => use(ctx)
    })
    const { nuxt, hook } = fakeNuxt()
    await plugin({}, nuxt)
    const items: unknown[] = []
    for (const [name, listener] of hook.mock.calls) {
      if (name === 'desktop:nav-items') await listener(items)
    }
    return items
  }

  it('links to the plugin root by default, tagged with the plugin id', async () => {
    expect(await navItemsOf((ctx) => ctx.addNavItem({ label: 'Notes', icon: 'i-lucide-notebook' }))).toEqual([
      { id: 'my-notes', label: 'Notes', icon: 'i-lucide-notebook', to: '/my-notes' }
    ])
  })

  it('links to a page of the plugin, relative to its page prefix or absolute', async () => {
    const items = await navItemsOf((ctx) => {
      ctx.addNavItem({ label: 'Archive', to: 'archive' })
      ctx.addNavItem({ label: 'Tags', to: '/my-notes/tags' })
    })
    expect(items).toEqual([
      { id: 'my-notes', label: 'Archive', to: '/my-notes/archive' },
      { id: 'my-notes', label: 'Tags', to: '/my-notes/tags' }
    ])
  })

  it('contributes nothing when the plugin adds no item', async () => {
    expect(await navItemsOf(() => {})).toEqual([])
  })

  it('rejects a link outside the plugin, naming the plugin', async () => {
    await expect(navItemsOf((ctx) => ctx.addNavItem({ label: 'Home', to: '/' }))).rejects.toThrowError(
      /"my-notes".*"\/".*"\/my-notes\/"/
    )
    await expect(
      navItemsOf((ctx) => ctx.addNavItem({ label: 'Up', to: '../other' }))
    ).rejects.toThrowError(/"my-notes"/)
  })

  it('rejects an empty label, naming the plugin', async () => {
    await expect(navItemsOf((ctx) => ctx.addNavItem({ label: ' ' }))).rejects.toThrowError(
      /"my-notes".*label/
    )
  })

  it('rejects a missing item or a non-string icon, naming the plugin', async () => {
    await expect(
      navItemsOf((ctx) => ctx.addNavItem(undefined as never))
    ).rejects.toThrowError(/"my-notes".*label/)
    await expect(
      navItemsOf((ctx) => ctx.addNavItem({ label: 'Notes', icon: 42 as never }))
    ).rejects.toThrowError(/"my-notes".*icon/)
  })

  it('trims the label', async () => {
    expect(await navItemsOf((ctx) => ctx.addNavItem({ label: '  Notes ' }))).toEqual([
      { id: 'my-notes', label: 'Notes', to: '/my-notes' }
    ])
  })
})

describe('plugin context: pages and alert pages', () => {
  type Ctx = Parameters<NonNullable<Parameters<typeof defineDesktopPlugin>[0]['setup']>>[2]

  async function pagesOf(use: (ctx: Ctx) => void) {
    const plugin = defineDesktopPlugin({
      meta: { id: 'my-notes', url: PLUGIN_URL },
      setup: (_options, _nuxt, ctx) => use(ctx)
    })
    await plugin({}, fakeNuxt().nuxt)
    const pages: unknown[] = []
    for (const [extend] of kit.extendPages.mock.calls) extend(pages)
    return pages
  }

  it('adds pages under the plugin prefix, named after the plugin, and returns their paths', async () => {
    const paths: string[] = []
    const pages = await pagesOf((ctx) => {
      paths.push(ctx.addPage('', './runtime/pages/index.vue'))
      paths.push(ctx.addPage('notes/archive', '/abs/Archive.vue'))
      paths.push(ctx.addPage('/my-notes/edit', './runtime/pages/edit.vue'))
    })
    expect(paths).toEqual(['/my-notes', '/my-notes/notes/archive', '/my-notes/edit'])
    expect(pages).toEqual([
      { name: 'my-notes', path: '/my-notes', file: '/plugins/my-notes/runtime/pages/index.vue' },
      { name: 'my-notes-notes-archive', path: '/my-notes/notes/archive', file: '/abs/Archive.vue' },
      { name: 'my-notes-edit', path: '/my-notes/edit', file: '/plugins/my-notes/runtime/pages/edit.vue' }
    ])
  })

  it('adds alert pages under the plugin prefix, without the app shell', async () => {
    let path: string | undefined
    const pages = await pagesOf((ctx) => {
      path = ctx.addAlertPage('alert', './runtime/pages/alert.vue')
    })
    expect(path).toBe('/my-notes/alert')
    expect(pages).toEqual([
      {
        name: 'my-notes-alert',
        path: '/my-notes/alert',
        file: '/plugins/my-notes/runtime/pages/alert.vue',
        meta: { shell: false }
      }
    ])
  })

  it.each(['/other/alert', '/my-notesx/alert', '/', '../other', 'a/../../other', './alert'])(
    'rejects the page path %j, which is outside the plugin prefix, naming the plugin',
    async (path) => {
      await expect(pagesOf((ctx) => ctx.addPage(path, '/abs/Page.vue'))).rejects.toThrowError(
        `Plugin "my-notes": page path ${JSON.stringify(path)} must live under "/my-notes/".`
      )
      await expect(
        pagesOf((ctx) => ctx.addAlertPage(path, '/abs/Alert.vue'))
      ).rejects.toThrowError(/"my-notes".*must live under "\/my-notes\/"/)
      expect(kit.extendPages).not.toHaveBeenCalled()
    }
  )

  it('rejects a page without a component path, naming the plugin', async () => {
    await expect(pagesOf((ctx) => ctx.addPage('list', ''))).rejects.toThrowError(
      /"my-notes".*component/
    )
  })
})
