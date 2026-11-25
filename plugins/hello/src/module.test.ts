import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt, NuxtPage } from 'nuxt/schema'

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

const { default: hello } = await import('./module')
const { default: register } = await import('./main')

const hook = vi.fn()
// Nuxt installs a module once per instance, so every test gets a fresh one.
let nuxt: Nuxt

beforeEach(() => {
  for (const mock of [...Object.values(kit), hook]) mock.mockReset()
  nuxt = { options: {}, hook } as unknown as Nuxt
})

const exists = (path: unknown) => existsSync(String(path))
const isNotEmptyDir = (path: unknown) => exists(path) && readdirSync(String(path)).length > 0

describe('hello plugin module', () => {
  it('is named after its id', async () => {
    expect(await hello.getMeta?.()).toMatchObject({ name: '@nuxtbuilder/plugin-hello' })
  })

  it('serves GET /api/_hello/greeting from a handler file that exists', async () => {
    await hello({}, nuxt)

    expect(kit.addServerHandler).toHaveBeenCalledOnce()
    const [route] = kit.addServerHandler.mock.calls[0]!
    expect(route).toMatchObject({ route: '/api/_hello/greeting', method: 'get' })
    expect(exists(route.handler)).toBe(true)
  })

  it('adds its components under the Hello prefix from a directory with files in it', async () => {
    await hello({}, nuxt)

    expect(kit.addComponentsDir).toHaveBeenCalledOnce()
    const [dir] = kit.addComponentsDir.mock.calls[0]!
    expect(dir.prefix).toBe('Hello')
    expect(isNotEmptyDir(dir.path)).toBe(true)
  })

  it('adds /hello as a page backed by a file that exists', async () => {
    await hello({}, nuxt)

    expect(kit.extendPages).toHaveBeenCalledOnce()
    const pages: NuxtPage[] = []
    kit.extendPages.mock.calls[0]![0](pages)
    expect(pages).toEqual([{ name: 'hello', path: '/hello', file: expect.any(String) }])
    expect(exists(pages[0]!.file)).toBe(true)
  })

  it('adds a Hello nav item linking to /hello', async () => {
    await hello({}, nuxt)

    const call = hook.mock.calls.find(([name]) => name === 'desktop:nav-items')!
    const items: unknown[] = []
    await call[1](items)
    expect(items).toEqual([{ id: 'hello', label: 'Hello', icon: 'i-lucide-hand', to: '/hello' }])
  })

  it('auto-imports its composables from a directory with files in it', async () => {
    await hello({}, nuxt)

    expect(kit.addImportsDir).toHaveBeenCalledOnce()
    expect(isNotEmptyDir(kit.addImportsDir.mock.calls[0]![0])).toBe(true)
  })

  it('contributes a main module that exists, with its declared channels', async () => {
    await hello({}, nuxt)

    expect(hook).toHaveBeenCalledWith('desktop:main-contributions', expect.any(Function))
    const list: unknown[] = []
    await hook.mock.calls[0]![1](list)
    expect(list).toEqual([
      {
        id: 'hello',
        entry: fileURLToPath(new URL('./main.ts', import.meta.url)),
        channels: ['plugin:hello:greet', 'plugin:hello:greeted']
      }
    ])
  })

  it('asks Tailwind to scan its own folder, which holds the components', async () => {
    await hello({}, nuxt)

    expect(hook).toHaveBeenCalledWith('desktop:tailwind-sources', expect.any(Function))
    const call = hook.mock.calls.find(([name]) => name === 'desktop:tailwind-sources')!
    const sources: string[] = []
    await call[1](sources)
    expect(sources).toEqual([fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]$/, '')])
    expect(isNotEmptyDir(join(sources[0]!, 'runtime', 'components'))).toBe(true)
  })

  it('adds a Settings → General section backed by a component file that exists', async () => {
    await hello({}, nuxt)

    const call = hook.mock.calls.find(([name]) => name === 'desktop:general-settings-sections')!
    const sections: Array<{ id: string; component: string }> = []
    await call[1](sections)
    expect(sections).toEqual([{ id: 'hello', component: expect.stringMatching(/\.vue$/) }])
    expect(exists(sections[0]!.component)).toBe(true)
  })

  it('declares every channel its main module handles', async () => {
    await hello({}, nuxt)
    const list: Array<{ channels: string[] }> = []
    await hook.mock.calls[0]![1](list)
    const handle = vi.fn()
    const tray = { set: vi.fn(), clear: vi.fn() }
    await register({
      handle,
      push: vi.fn(),
      onStart: vi.fn(),
      onStop: vi.fn(),
      onResume: vi.fn(),
      onClockChange: vi.fn(),
      tray,
      alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
      openExternal: vi.fn(),
      signIn: vi.fn(),
      secrets: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      devSeed: false,
      dataDirectory: '/nonexistent',
      pickFolder: vi.fn(),
      notify: vi.fn()
    })

    const handled = handle.mock.calls.map(([channel]) => channel)
    expect(handled.length).toBeGreaterThan(0)
    expect(list[0]!.channels).toEqual(expect.arrayContaining(handled))
  })
})
