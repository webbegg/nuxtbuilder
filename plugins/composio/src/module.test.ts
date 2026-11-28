import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt } from 'nuxt/schema'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'

const { default: composio } = await import('./module')
const { default: register } = await import('./main')

const hook = vi.fn()
let nuxt: Nuxt

beforeEach(() => {
  hook.mockReset()
  nuxt = { options: {}, hook } as unknown as Nuxt
})

const hookCall = (name: string) => hook.mock.calls.find(([hookName]) => hookName === name)!

describe('composio plugin module', () => {
  it('is named after its id', async () => {
    expect(await composio.getMeta?.()).toMatchObject({ name: '@nuxtbuilder/plugin-composio' })
  })

  it('adds a Settings → Integrations section backed by a component file that exists', async () => {
    await composio({}, nuxt)
    const sections: Array<{ id: string; component: string; section?: string }> = []
    for (const [name, add] of hook.mock.calls) if (name === 'desktop:general-settings-sections') await add(sections)
    expect(sections).toEqual([
      { id: 'composio', section: 'integrations', component: expect.stringMatching(/IntegrationsSection\.vue$/) }
    ])
    expect(existsSync(sections[0]!.component)).toBe(true)
  })

  it('says in Settings that calls go through Composio\'s cloud and run with the user\'s own key', async () => {
    await composio({}, nuxt)
    const sections: Array<{ component: string }> = []
    for (const [name, add] of hook.mock.calls) if (name === 'desktop:general-settings-sections') await add(sections)
    const template = readFileSync(sections[0]!.component, 'utf8')
    expect(template).toMatch(/through Composio's cloud/)
    expect(template).toMatch(/your own Composio/)
    expect(template).toMatch(/type="password"/)
  })

  it('contributes its main module with exactly the channels it handles', async () => {
    await composio({}, nuxt)
    const list: Array<{ id: string; entry: string; channels: string[] }> = []
    await hookCall('desktop:main-contributions')[1](list)
    const ctx = fakeDesktopMainContext()
    await register(ctx)

    expect(list[0]!.entry).toBe(fileURLToPath(new URL('./main.ts', import.meta.url)))
    expect([...list[0]!.channels].sort()).toEqual([...ctx.handlers.keys()].sort())
  })
})
