import { describe, expect, it } from 'vitest'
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

  it('rejects signIn unless the test provides one', async () => {
    await expect(fakeDesktopMainContext().signIn(PROVIDER)).rejects.toThrow(
      'signIn is not faked: pass one in the overrides.'
    )
  })

  it('uses the overrides instead of its own members', async () => {
    const signIn: DesktopMainContext['signIn'] = async () => ({ accessToken: 'access' })
    const handle = (): void => {}
    const ctx = fakeDesktopMainContext({ signIn, handle })

    expect(ctx.handle).toBe(handle)
    await expect(ctx.signIn(PROVIDER)).resolves.toEqual({ accessToken: 'access' })
  })
})
