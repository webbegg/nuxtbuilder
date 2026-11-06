import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt, NuxtPage } from 'nuxt/schema'
import type { DesktopMainContext } from '@nuxtbuilder/kit/main'
import { fakeDesktopMainContext, type FakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { ACCOUNT_CHANNELS } from './account'

// The module is exercised without a running Nuxt: `nuxt/kit` is faked so the test sees
// exactly what the plugin registers.
const kit = vi.hoisted(() => ({ extendPages: vi.fn(), addComponentsDir: vi.fn() }))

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

async function mainContributions(): Promise<Array<{ id: string; entry: string; channels: string[]; options?: unknown }>> {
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

  it('contributes a main module that exists, with its alert, agenda, calendar and Google account channels', async () => {
    expect(await mainContributions()).toEqual([
      {
        id: 'google-calendar',
        entry: fileURLToPath(new URL('./main.ts', import.meta.url)),
        channels: [
          'plugin:google-calendar:reminder-settings',
          'plugin:google-calendar:set-reminder-settings',
          'plugin:google-calendar:alert',
          'plugin:google-calendar:join',
          'plugin:google-calendar:open-calendar',
          'plugin:google-calendar:dismiss',
          'plugin:google-calendar:snooze',
          'plugin:google-calendar:test',
          'plugin:google-calendar:today',
          'plugin:google-calendar:tomorrow',
          'plugin:google-calendar:join-event',
          'plugin:google-calendar:calendars',
          'plugin:google-calendar:select-calendars',
          'plugin:google-calendar:special-events',
          'plugin:google-calendar:set-special-events',
          'plugin:google-calendar:account',
          'plugin:google-calendar:sign-in',
          'plugin:google-calendar:sign-out',
          'plugin:google-calendar:client',
          'plugin:google-calendar:set-client'
        ]
      }
    ])
  })

  it("adds its components under the GoogleCalendar prefix, today's agenda among them", async () => {
    await googleCalendar({}, nuxt)

    expect(kit.addComponentsDir).toHaveBeenCalledOnce()
    const [dir] = kit.addComponentsDir.mock.calls[0]!
    expect(dir.prefix).toBe('GoogleCalendar')
    expect(existsSync(join(dir.path, 'Agenda.vue'))).toBe(true)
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

  it('adds the meeting reminders to Settings → Notifications, from a file that exists', async () => {
    await googleCalendar({}, nuxt)

    const sections: Array<{ id: string; component: string; section?: string }> = []
    for (const [name, add] of hook.mock.calls) if (name === 'desktop:general-settings-sections') await add(sections)
    const notifications = sections.filter(({ section }) => section === 'notifications')
    expect(notifications).toEqual([
      { id: 'google-calendar', component: expect.stringMatching(/NotificationsSection\.vue$/), section: 'notifications' }
    ])
    expect(existsSync(notifications[0]!.component)).toBe(true)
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

  it('hands the OAuth client the app sets in its nuxt.config to the main module', async () => {
    nuxt = { options: { googleCalendar: { clientId: 'app-id', clientSecret: 'app-secret' } }, hook } as unknown as Nuxt
    const [contribution] = await mainContributions()
    expect(contribution!.options).toEqual({ clientId: 'app-id', clientSecret: 'app-secret' })
  })
})

describe('google-calendar main module: the OAuth client from the plugin options', () => {
  const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/settings' } }

  async function registered(ctx: DesktopMainContext & Pick<FakeDesktopMainContext, 'hooks' | 'handlers'>) {
    await register(ctx)
    for (const start of ctx.hooks.start) await start()
    return (channel: string) => ctx.handlers.get(channel)!(EVENT)
  }

  it('signs in with the client id and secret from its options', async () => {
    const signIn = vi.fn(() => new Promise<never>(() => {}))
    const call = await registered(
      fakeDesktopMainContext({ signIn, options: { clientId: 'app-id', clientSecret: 'app-secret' } })
    )

    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({ status: 'signed-out' })
    void call(ACCOUNT_CHANNELS.signIn)
    await vi.waitFor(() => expect(signIn).toHaveBeenCalledOnce())
    expect(signIn.mock.calls[0]).toEqual([
      expect.objectContaining({ clientId: 'app-id', clientSecret: 'app-secret' }),
      expect.anything()
    ])
  })

  it.each([
    ['without options', {}],
    ['with a client secret but no client id', { clientSecret: 'app-secret' }],
    ['with a client id that is not a string', { clientId: 42 }]
  ])('is unconfigured %s', async (_label, options) => {
    const call = await registered(fakeDesktopMainContext({ options }))
    expect(await call(ACCOUNT_CHANNELS.account)).toEqual({ status: 'unconfigured' })
  })
})
