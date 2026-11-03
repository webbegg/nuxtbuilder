import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'

// The module is exercised without a running Nuxt: `nuxt/kit` is faked so the test sees
// exactly what the plugin registers.
const kit = vi.hoisted(() => ({ extendPages: vi.fn() }))

vi.mock('nuxt/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('nuxt/kit')>()),
  ...kit
}))

const { default: googleCalendar } = await import('./module')
const { default: register } = await import('./main')

const hook = vi.fn()
let nuxt: Nuxt

beforeEach(() => {
  for (const mock of [...Object.values(kit), hook]) mock.mockReset()
  nuxt = { options: {}, hook } as unknown as Nuxt
})

async function mainContributions(): Promise<Array<{ id: string; entry: string; channels: string[] }>> {
  await googleCalendar({}, nuxt)
  const call = hook.mock.calls.find(([name]) => name === 'desktop:main-contributions')!
  const list: Array<{ id: string; entry: string; channels: string[] }> = []
  await call[1](list)
  return list
}

describe('google-calendar plugin module', () => {
  it('is named after its id', async () => {
    expect(await googleCalendar.getMeta?.()).toMatchObject({
      name: '@nuxtbuilder/plugin-google-calendar'
    })
  })

  it('adds the alert page at /google-calendar/alert, without the app shell, from a file that exists', async () => {
    await googleCalendar({}, nuxt)

    expect(kit.extendPages).toHaveBeenCalledOnce()
    const pages: NuxtPage[] = []
    kit.extendPages.mock.calls[0]![0](pages)
    expect(pages).toEqual([
      {
        name: 'google-calendar-alert',
        path: '/google-calendar/alert',
        file: expect.stringMatching(/\.vue$/),
        meta: { shell: false }
      }
    ])
    expect(existsSync(pages[0]!.file!)).toBe(true)
  })

  it('contributes a main module that exists, with its alert and Google account channels', async () => {
    expect(await mainContributions()).toEqual([
      {
        id: 'google-calendar',
        entry: fileURLToPath(new URL('./main.ts', import.meta.url)),
        channels: [
          'plugin:google-calendar:alert',
          'plugin:google-calendar:join',
          'plugin:google-calendar:dismiss',
          'plugin:google-calendar:account',
          'plugin:google-calendar:sign-in',
          'plugin:google-calendar:sign-out'
        ]
      }
    ])
  })

  it('adds the Google account section to Settings → General, from a file that exists', async () => {
    await googleCalendar({}, nuxt)

    const call = hook.mock.calls.find(([name]) => name === 'desktop:general-settings-sections')!
    const sections: Array<{ id: string; component: string }> = []
    await call[1](sections)
    expect(sections).toEqual([
      { id: 'google-calendar', component: expect.stringMatching(/GeneralSection\.vue$/) }
    ])
    expect(existsSync(sections[0]!.component)).toBe(true)
  })

  it('declares every channel its main module handles, and seeds no meeting by default', async () => {
    const [contribution] = await mainContributions()
    const ctx = fakeDesktopMainContext()
    await register(ctx)
    for (const start of ctx.hooks.start) await start()

    const handled = [...ctx.handlers.keys()]
    expect(contribution!.channels).toEqual(handled)
    expect(ctx.alert).toBeUndefined()
  })

  it('alerts on two seeded meetings, one joinable, when the framework seeds the plugin', async () => {
    const ctx = fakeDesktopMainContext({ devSeed: true })
    await register(ctx)
    for (const start of ctx.hooks.start) await start()
    for (const stop of ctx.hooks.stop) await stop()

    expect(ctx.alert?.route).toBe('/google-calendar/alert')
    expect(ctx.alert?.data).toMatchObject({
      meetings: [
        { title: 'Daily standup', joinable: true },
        { title: 'Design review', joinable: false }
      ]
    })
  })
})
