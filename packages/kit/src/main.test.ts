import { describe, expect, it, vi } from 'vitest'
import { defineDesktopMain } from './main'
import { fakeDesktopMainContext } from './testing'

describe('defineDesktopMain', () => {
  it('returns the register function unchanged', () => {
    const register = vi.fn()
    expect(defineDesktopMain(register)).toBe(register)
  })

  it('lets a register function declare handlers through the context', async () => {
    const ctx = fakeDesktopMainContext()
    const register = defineDesktopMain(({ handle }) => {
      handle('plugin:hello:ping', (_event, name) => `pong ${String(name)}`)
    })

    await register(ctx)

    expect([...ctx.handlers.keys()]).toEqual(['plugin:hello:ping'])
    expect(ctx.handlers.get('plugin:hello:ping')!({ senderFrame: null }, 'x')).toBe('pong x')
  })

  it('lets a register function use the lifecycle hooks and its tray items', async () => {
    const ctx = fakeDesktopMainContext()
    const register = defineDesktopMain(({ onStart, onStop, onResume, tray }) => {
      onStart(() => tray.set([{ label: 'Sync now', enabled: false, click: () => {} }]))
      onStop(() => tray.clear())
      onResume(async () => {})
    })

    await register(ctx)
    for (const hook of ctx.hooks.start) await hook()

    expect(ctx.hooks.stop).toHaveLength(1)
    expect(ctx.hooks.resume).toHaveLength(1)
    expect(ctx.trayItems).toEqual([{ label: 'Sync now', enabled: false, click: expect.any(Function) }])
  })

  it('lets a register function sign in and keep the tokens in its secrets', async () => {
    const ctx = fakeDesktopMainContext({
      signIn: async () => ({ accessToken: 'access', refreshToken: 'refresh' })
    })
    const register = defineDesktopMain(async ({ signIn, secrets }) => {
      const tokens = await signIn({
        authorizationEndpoint: 'https://accounts.example.com/auth',
        tokenEndpoint: 'https://oauth2.example.com/token',
        clientId: 'client',
        scopes: ['openid']
      })
      if (tokens.refreshToken) await secrets.set('refresh-token', tokens.refreshToken)
    })

    await register(ctx)

    expect(ctx.secretValues.get('refresh-token')).toBe('refresh')
  })

  it('lets a register function open its alert and a URL in the browser', async () => {
    const alerts = { open: vi.fn(), update: vi.fn(), close: vi.fn() }
    const ctx = fakeDesktopMainContext({ alerts })
    const register = defineDesktopMain(async ({ alerts, openExternal }) => {
      alerts.open('/hello/alert', { greeting: 'hi' })
      alerts.update({ greeting: 'hello' })
      await openExternal('https://example.com')
      alerts.close()
    })

    await register(ctx)

    expect(alerts.open).toHaveBeenCalledWith('/hello/alert', { greeting: 'hi' })
    expect(alerts.update).toHaveBeenCalledWith({ greeting: 'hello' })
    expect(ctx.openedUrls).toEqual(['https://example.com'])
    expect(alerts.close).toHaveBeenCalledOnce()
  })
})
