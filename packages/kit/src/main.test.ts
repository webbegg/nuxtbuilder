import { describe, expect, it, vi } from 'vitest'
import { defineDesktopMain, type DesktopMainContext } from './main'

describe('defineDesktopMain', () => {
  it('returns the register function unchanged', () => {
    const register = vi.fn()
    expect(defineDesktopMain(register)).toBe(register)
  })

  it('lets a register function declare handlers through the context', async () => {
    const handle = vi.fn()
    const ctx: DesktopMainContext = {
      handle,
      onStart: vi.fn(),
      onStop: vi.fn(),
      onResume: vi.fn(),
      tray: { set: vi.fn(), clear: vi.fn() },
      alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
      openExternal: vi.fn(),
      signIn: vi.fn(),
      secrets: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
    }
    const register = defineDesktopMain(({ handle }) => {
      handle('plugin:hello:ping', (_event, name) => `pong ${String(name)}`)
    })

    await register(ctx)

    expect(handle).toHaveBeenCalledWith('plugin:hello:ping', expect.any(Function))
    const handler = handle.mock.calls[0]![1] as (event: unknown, ...args: unknown[]) => unknown
    expect(handler({ senderFrame: null }, 'x')).toBe('pong x')
  })

  it('lets a register function use the lifecycle hooks and its tray items', async () => {
    const tray = { set: vi.fn(), clear: vi.fn() }
    const ctx: DesktopMainContext = {
      handle: vi.fn(),
      onStart: vi.fn(),
      onStop: vi.fn(),
      onResume: vi.fn(),
      tray,
      alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
      openExternal: vi.fn(),
      signIn: vi.fn(),
      secrets: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
    }
    const register = defineDesktopMain(({ onStart, onStop, onResume, tray }) => {
      onStart(() => tray.set([{ label: 'Sync now', enabled: false, click: () => {} }]))
      onStop(() => tray.clear())
      onResume(async () => {})
    })

    await register(ctx)
    const start = vi.mocked(ctx.onStart).mock.calls[0]![0]
    await start()

    expect(ctx.onStop).toHaveBeenCalledWith(expect.any(Function))
    expect(ctx.onResume).toHaveBeenCalledWith(expect.any(Function))
    expect(tray.set).toHaveBeenCalledWith([
      { label: 'Sync now', enabled: false, click: expect.any(Function) }
    ])
  })

  it('lets a register function sign in and keep the tokens in its secrets', async () => {
    const values = new Map<string, string>()
    const ctx: DesktopMainContext = {
      handle: vi.fn(),
      onStart: vi.fn(),
      onStop: vi.fn(),
      onResume: vi.fn(),
      tray: { set: vi.fn(), clear: vi.fn() },
      alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
      openExternal: vi.fn(),
      signIn: vi.fn(async () => ({ accessToken: 'access', refreshToken: 'refresh' })),
      secrets: {
        get: async (key) => values.get(key),
        set: async (key, value) => void values.set(key, value),
        delete: async (key) => void values.delete(key)
      },
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
    }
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

    expect(values.get('refresh-token')).toBe('refresh')
  })

  it('lets a register function open its alert and a URL in the browser', async () => {
    const alerts = { open: vi.fn(), update: vi.fn(), close: vi.fn() }
    const openExternal = vi.fn(async () => {})
    const ctx: DesktopMainContext = {
      handle: vi.fn(),
      onStart: vi.fn(),
      onStop: vi.fn(),
      onResume: vi.fn(),
      tray: { set: vi.fn(), clear: vi.fn() },
      alerts,
      openExternal,
      signIn: vi.fn(),
      secrets: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
      storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
    }
    const register = defineDesktopMain(async ({ alerts, openExternal }) => {
      alerts.open('/hello/alert', { greeting: 'hi' })
      alerts.update({ greeting: 'hello' })
      await openExternal('https://example.com')
      alerts.close()
    })

    await register(ctx)

    expect(alerts.open).toHaveBeenCalledWith('/hello/alert', { greeting: 'hi' })
    expect(alerts.update).toHaveBeenCalledWith({ greeting: 'hello' })
    expect(openExternal).toHaveBeenCalledWith('https://example.com')
    expect(alerts.close).toHaveBeenCalledOnce()
  })
})
