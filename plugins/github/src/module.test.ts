import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt } from 'nuxt/schema'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'

// `nuxt/kit` is faked so the test sees exactly what the plugin registers.
const kit = vi.hoisted(() => ({ addComponentsDir: vi.fn() }))

vi.mock('nuxt/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('nuxt/kit')>()),
  ...kit
}))

const { default: github } = await import('./module')
const { default: register } = await import('./main')

const hook = vi.fn()
let nuxt: Nuxt

beforeEach(() => {
  for (const mock of [...Object.values(kit), hook]) mock.mockReset()
  nuxt = { options: {}, hook } as unknown as Nuxt
})

const hookCall = (name: string) => hook.mock.calls.find(([hookName]) => hookName === name)!

describe('github plugin module', () => {
  it('is named after its id', async () => {
    expect(await github.getMeta?.()).toMatchObject({ name: '@nuxtbuilder/plugin-github' })
  })

  it('adds its components under the Github prefix, from a directory with files in it', async () => {
    await github({}, nuxt)

    const [dir] = kit.addComponentsDir.mock.calls[0]!
    expect(dir.prefix).toBe('Github')
    expect(existsSync(dir.path) && readdirSync(dir.path).length > 0).toBe(true)
  })

  it('adds Settings → Integrations and Notifications sections backed by component files that exist', async () => {
    await github({}, nuxt)

    const sections: Array<{ id: string; component: string; section?: string }> = []
    for (const [name, add] of hook.mock.calls) if (name === 'desktop:general-settings-sections') await add(sections)
    expect(sections).toEqual([
      { id: 'github', section: 'integrations', component: expect.stringMatching(/IntegrationsSection\.vue$/) },
      { id: 'github', section: 'notifications', component: expect.stringMatching(/NotificationsSection\.vue$/) }
    ])
    for (const { component } of sections) expect(existsSync(component)).toBe(true)
  })

  it('contributes its main module with exactly the channels it handles', async () => {
    await github({}, nuxt)
    const list: Array<{ id: string; entry: string; channels: string[] }> = []
    await hookCall('desktop:main-contributions')[1](list)
    const ctx = fakeDesktopMainContext()
    await register(ctx)

    expect(list[0]!.entry).toBe(fileURLToPath(new URL('./main.ts', import.meta.url)))
    expect([...list[0]!.channels].sort()).toEqual([...ctx.handlers.keys()].sort())
  })
})
