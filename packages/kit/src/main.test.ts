import { describe, expect, it, vi } from 'vitest'
import {
  checkBadgeCount,
  checkDesktopNotification,
  checkTrayTitle,
  defineDesktopMain,
  TRAY_TITLE_MAX_LENGTH
} from './main'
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

describe('checkTrayTitle', () => {
  it('accepts a short one-line text, and the empty text that clears it', () => {
    // An emoji joined with a zero-width joiner (U+200D) is one picture, not a control.
    const emoji = '\u{1F469}\u200d\u{1F4BB} 25m'
    for (const title of ['', '25m', 'Standup in 12m', emoji, 'x'.repeat(TRAY_TITLE_MAX_LENGTH)]) {
      expect(() => checkTrayTitle(title)).not.toThrow()
    }
  })

  it.each([
    ['a number', 25, 'Tray title must be a string'],
    ['undefined', undefined, 'Tray title must be a string'],
    ['a line break', 'Now\nNext', 'Tray title must be one line'],
    ['an ANSI escape', '\u001b[31m25m', 'Tray title must be one line'],
    ['a tab', 'a\tb', 'Tray title must be one line'],
    ['a next-line mark', 'a\u0085b', 'Tray title must be one line'],
    ['a bidi override', 'a\u202eb', 'Tray title must be one line'],
    ['a too long text', 'x'.repeat(TRAY_TITLE_MAX_LENGTH + 1), 'Tray title must be at most 40 characters']
  ])('refuses %s', (_name, title, message) => {
    expect(() => checkTrayTitle(title)).toThrow(message)
  })
})

describe('checkBadgeCount', () => {
  it('accepts 0 and positive integers', () => {
    for (const count of [0, 1, 99, 1000]) expect(() => checkBadgeCount(count)).not.toThrow()
  })

  it('refuses anything else', () => {
    for (const count of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '3', undefined, null]) {
      expect(() => checkBadgeCount(count)).toThrow('Badge count must be a non-negative integer')
    }
  })
})

describe('checkDesktopNotification', () => {
  it('accepts a title with an optional body and click handler', () => {
    expect(() => checkDesktopNotification({ title: 'Standup', body: 'In 5 minutes', onClick: () => {} })).not.toThrow()
    expect(() => checkDesktopNotification({ title: 'Standup' })).not.toThrow()
  })

  it('throws for a missing or empty title, a body that is not text and a click that is not a function', () => {
    expect(() => checkDesktopNotification(undefined)).toThrow('Notification must be an object')
    expect(() => checkDesktopNotification({ title: '  ' })).toThrow('Notification title must be a non-empty string')
    expect(() => checkDesktopNotification({ title: 'A', body: 1 })).toThrow('Notification body must be a string')
    expect(() => checkDesktopNotification({ title: 'A', onClick: 'open' })).toThrow('Notification onClick must be a function')
  })
})
