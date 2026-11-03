import { describe, expect, it, vi } from 'vitest'
import { defineDesktopMain, type DesktopMainContext } from './main'
import { fakeDesktopMainContext } from './testing'

const PROVIDER = {
  authorizationEndpoint: 'https://accounts.example.com/auth',
  tokenEndpoint: 'https://oauth2.example.com/token',
  clientId: 'client',
  scopes: ['openid']
}

describe('fakeDesktopMainContext', () => {
  it('has no plugin options unless given, so a plugin sees what an app that sets none gives it', async () => {
    const seen: unknown[] = []
    const register = defineDesktopMain(({ options }) => void seen.push(options))

    await register(fakeDesktopMainContext())
    await register(fakeDesktopMainContext({ options: { clientId: 'client' } }))

    expect(seen).toEqual([{}, { clientId: 'client' }])
  })

  it('records the handlers and lifecycle hooks a plugin registers', async () => {
    const ctx = fakeDesktopMainContext()
    const start = (): void => {}
    const stop = (): void => {}
    const resume = (): void => {}
    await defineDesktopMain(({ handle, onStart, onStop, onResume }) => {
      handle('plugin:hello:ping', () => 'pong')
      onStart(start)
      onStop(stop)
      onResume(resume)
    })(ctx)

    expect([...ctx.handlers.keys()]).toEqual(['plugin:hello:ping'])
    expect(ctx.handlers.get('plugin:hello:ping')?.({ senderFrame: null })).toBe('pong')
    expect(ctx.hooks).toEqual({ start: [start], stop: [stop], resume: [resume] })
  })

  it('keeps the tray items, the open alert and the opened URLs', async () => {
    const ctx = fakeDesktopMainContext()
    ctx.tray.set([{ label: 'Sync now', enabled: true, click: () => {} }])
    ctx.alerts.open('/hello/alert', { n: 1 })
    ctx.alerts.update({ n: 2 })
    await ctx.openExternal('https://example.com')

    expect(ctx.trayItems.map(({ label }) => label)).toEqual(['Sync now'])
    expect(ctx.alert).toEqual({ route: '/hello/alert', data: { n: 2 } })
    expect(ctx.openedUrls).toEqual(['https://example.com'])

    ctx.tray.clear()
    ctx.alerts.close()
    expect(ctx.trayItems).toEqual([])
    expect(ctx.alert).toBeUndefined()
  })

  it('keeps the size the alert was opened with, when one was given', () => {
    const ctx = fakeDesktopMainContext()
    ctx.alerts.open('/hello/alert', { n: 1 }, { width: 500 })
    ctx.alerts.update({ n: 2 })
    expect(ctx.alert).toEqual({ route: '/hello/alert', data: { n: 2 }, size: { width: 500 } })
  })

  it('keeps secrets and stored values in memory, storing copies', async () => {
    const ctx = fakeDesktopMainContext()
    const value = { ids: ['a'] }
    await ctx.secrets.set('token', 'secret')
    await ctx.storage.set('handled', value)
    value.ids.push('b')

    await expect(ctx.secrets.get('token')).resolves.toBe('secret')
    await expect(ctx.storage.get('handled')).resolves.toEqual({ ids: ['a'] })
    await ctx.secrets.delete('token')
    expect(ctx.secretValues.has('token')).toBe(false)
    expect(ctx.storedValues.get('handled')).toEqual({ ids: ['a'] })
  })

  it('shares the backing maps it is given, so a second context sees what the first stored', async () => {
    const secretValues = new Map([['token', 'old']])
    const storedValues = new Map<string, unknown>()
    const first = fakeDesktopMainContext({}, { secretValues, storedValues })
    await first.secrets.set('token', 'new')
    await first.storage.set('handled', { ids: ['a'] })

    const second = fakeDesktopMainContext({}, { secretValues, storedValues })
    await expect(second.secrets.get('token')).resolves.toBe('new')
    const read = await second.storage.get('handled')
    expect(read).toEqual({ ids: ['a'] })
    expect(read).not.toBe(storedValues.get('handled'))
    expect(second.secretValues).toBe(secretValues)
    expect(second.storedValues).toBe(storedValues)
  })

  it("wraps the storage and secrets calls in the given spy, so a test can count, inspect and replace them", async () => {
    const ctx = fakeDesktopMainContext({}, { spy: vi.fn })
    await ctx.storage.set('handled', ['a'])
    await ctx.secrets.set('token', 'secret')

    expect(ctx.storage.set).toHaveBeenCalledExactlyOnceWith('handled', ['a'])
    expect(ctx.secrets.set).toHaveBeenCalledExactlyOnceWith('token', 'secret')
    expect(ctx.storage.get).not.toHaveBeenCalled()
    await expect(ctx.storage.get('handled')).resolves.toEqual(['a'])

    vi.mocked(ctx.secrets.get).mockRejectedValueOnce(new Error('locked'))
    await expect(ctx.secrets.get('token')).rejects.toThrow('locked')
    await expect(ctx.secrets.get('token')).resolves.toBe('secret')

    const write = vi.mocked(ctx.storage.set).getMockImplementation()!
    vi.mocked(ctx.storage.set).mockImplementation(async (key, value) =>
      key === 'broken' ? Promise.reject(new Error('read-only disk')) : write(key, value)
    )
    await expect(ctx.storage.set('broken', 1)).rejects.toThrow('read-only disk')
    await ctx.storage.set('kept', 2)
    expect(ctx.storedValues).toEqual(new Map<string, unknown>([['handled', ['a']], ['kept', 2]]))
    expect(ctx.storage.delete).not.toHaveBeenCalled()
    expect(ctx.secrets.delete).not.toHaveBeenCalled()
  })

  it('accepts any spy that returns a function to call instead, with no test runner', async () => {
    const calls: unknown[][] = []
    const spy = <F extends (...args: never[]) => unknown>(implementation: F) =>
      ((...args: never[]) => (calls.push(args), implementation(...args))) as F
    const ctx = fakeDesktopMainContext({}, { spy })
    await ctx.secrets.set('token', 'secret')
    await ctx.storage.delete('handled')

    expect(calls).toEqual([['token', 'secret'], ['handled']])
  })

  it('rejects signIn unless the test provides one', async () => {
    await expect(fakeDesktopMainContext().signIn(PROVIDER)).rejects.toThrow(
      'signIn is not faked: pass one in the overrides.'
    )
  })

  it('reports the plugin as not seeded unless the test seeds it', () => {
    expect(fakeDesktopMainContext().devSeed).toBe(false)
    expect(fakeDesktopMainContext({ devSeed: true }).devSeed).toBe(true)
  })

  it('uses the overrides instead of its own members', async () => {
    const signIn: DesktopMainContext['signIn'] = async () => ({ accessToken: 'access' })
    const handle = (): void => {}
    const ctx = fakeDesktopMainContext({ signIn, handle })

    expect(ctx.handle).toBe(handle)
    await expect(ctx.signIn(PROVIDER)).resolves.toEqual({ accessToken: 'access' })
  })
})
