import { describe, expect, it, vi } from 'vitest'
import { defineDesktopMain, type DesktopMainContext } from './main'
import { fakeClock, fakeDesktopMainContext } from './testing'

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
    const clockChange = (): void => {}
    await defineDesktopMain(({ handle, onStart, onStop, onResume, onClockChange }) => {
      handle('plugin:hello:ping', () => 'pong')
      onStart(start)
      onStop(stop)
      onResume(resume)
      onClockChange(clockChange)
    })(ctx)

    expect([...ctx.handlers.keys()]).toEqual(['plugin:hello:ping'])
    expect(ctx.handlers.get('plugin:hello:ping')?.({ senderFrame: null })).toBe('pong')
    expect(ctx.hooks).toEqual({
      start: [start],
      stop: [stop],
      resume: [resume],
      clockChange: [clockChange]
    })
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

  it('keeps the tray title, checked as the host checks it', () => {
    const ctx = fakeDesktopMainContext()
    expect(ctx.trayTitle).toBe('')
    ctx.tray.setTitle('12m')
    expect(ctx.trayTitle).toBe('12m')
    expect(() => ctx.tray.setTitle('a\nb')).toThrow('one line')
    expect(ctx.trayTitle).toBe('12m')
  })

  it('records the notifications it shows, and shows none once they are turned off', () => {
    const ctx = fakeDesktopMainContext()
    expect(ctx.notify({ title: 'New ticket', body: 'ABC-1' })).toBe(true)
    ctx.notificationsEnabled = false
    expect(ctx.notify({ title: 'Ignored' })).toBe(false)

    expect(ctx.notifications).toEqual([{ title: 'New ticket', body: 'ABC-1' }])
  })

  it('records the badge count, 0 once cleared, and refuses a count the host would refuse', () => {
    const ctx = fakeDesktopMainContext()
    expect(ctx.badgeCount).toBe(0)
    ctx.badge.set(3)
    expect(ctx.badgeCount).toBe(3)
    ctx.badge.clear()
    expect(ctx.badgeCount).toBe(0)

    expect(() => ctx.badge.set(-1)).toThrow('Badge count must be a non-negative integer')
    expect(() => ctx.badge.set(1.5)).toThrow('Badge count must be a non-negative integer')
    expect(ctx.badgeCount).toBe(0)
  })

  it('throws for a notification the host would refuse', () => {
    const ctx = fakeDesktopMainContext()
    expect(() => ctx.notify({ title: '' })).toThrow('Notification title must be a non-empty string')
    expect(ctx.notifications).toEqual([])
  })

  it('records the pushes in order, as copies, like the host sends them', () => {
    const ctx = fakeDesktopMainContext()
    const data = { delta: 'Hi' }
    defineDesktopMain(({ push }) => {
      push('plugin:chat:event', data)
      push('plugin:chat:done', 1)
    })(ctx)
    data.delta = 'changed after the push'

    expect(ctx.pushed).toEqual([
      { channel: 'plugin:chat:event', data: { delta: 'Hi' } },
      { channel: 'plugin:chat:done', data: 1 }
    ])
  })

  it('throws for a push whose data does not survive structured cloning, as the host does', () => {
    const ctx = fakeDesktopMainContext()
    expect(() => ctx.push('plugin:chat:event', { run: () => {} })).toThrow()
    expect(ctx.pushed).toEqual([])
  })

  it('keeps the size the alert was opened with, when one was given', () => {
    const ctx = fakeDesktopMainContext()
    ctx.alerts.open('/hello/alert', { n: 1 }, { width: 500 })
    ctx.alerts.update({ n: 2 })
    expect(ctx.alert).toEqual({ route: '/hello/alert', data: { n: 2 }, size: { width: 500 } })
  })

  it('keeps the fullscreen mode the alert was opened with, when one was given', () => {
    const ctx = fakeDesktopMainContext()
    ctx.alerts.open('/hello/alert', { n: 1 }, { fullscreen: true })
    ctx.alerts.update({ n: 2 })
    expect(ctx.alert).toEqual({ route: '/hello/alert', data: { n: 2 }, fullscreen: true })
    ctx.alerts.open('/hello/alert', { n: 3 }, { fullscreen: false, height: 300 })
    expect(ctx.alert).toEqual({
      route: '/hello/alert',
      data: { n: 3 },
      size: { height: 300 },
      fullscreen: false
    })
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

  it('has a data directory path, which a test replaces with a real folder to write files', () => {
    expect(fakeDesktopMainContext().dataDirectory).toBe('/nonexistent/nuxtbuilder-plugin-data')
    expect(fakeDesktopMainContext({ dataDirectory: '/tmp/plugin-test' }).dataDirectory).toBe(
      '/tmp/plugin-test'
    )
  })

  it('answers pickFolder with the folders the test queued, in order, then as a cancel', async () => {
    const ctx = fakeDesktopMainContext()
    ctx.folderPicks.push('/Users/me/projects/app', undefined, '/Users/me/projects/site')

    await expect(ctx.pickFolder({ title: 'Link a folder' })).resolves.toBe('/Users/me/projects/app')
    await expect(ctx.pickFolder()).resolves.toBeUndefined()
    await expect(ctx.pickFolder()).resolves.toBe('/Users/me/projects/site')
    await expect(ctx.pickFolder()).resolves.toBeUndefined()
    expect(ctx.folderPicks).toEqual([])
  })

  it('uses the overrides instead of its own members', async () => {
    const signIn: DesktopMainContext['signIn'] = async () => ({ accessToken: 'access' })
    const handle = (): void => {}
    const ctx = fakeDesktopMainContext({ signIn, handle })

    expect(ctx.handle).toBe(handle)
    await expect(ctx.signIn(PROVIDER)).resolves.toEqual({ accessToken: 'access' })
  })
})

describe('fakeClock', () => {
  const START = Date.UTC(2026, 10, 3, 9, 0, 0)

  it('starts the wall clock at the given time and moves both clocks as time advances', async () => {
    const clock = fakeClock(START)
    expect(clock.now()).toBe(START)
    expect(clock.monotonicNow()).toBe(0)
    await clock.advance(1000)
    expect(clock.now()).toBe(START + 1000)
    expect(clock.monotonicNow()).toBe(1000)
  })

  it('fires due timers in order as time advances, each at its own time', async () => {
    const clock = fakeClock(START)
    const fired: Array<[string, number]> = []
    clock.timers.setTimeout(() => fired.push(['late', clock.now()]), 300)
    clock.timers.setTimeout(() => fired.push(['early', clock.now()]), 100)
    clock.timers.setTimeout(() => fired.push(['beyond', clock.now()]), 1000)

    await clock.advance(500)
    expect(fired).toEqual([
      ['early', START + 100],
      ['late', START + 300]
    ])
    expect(clock.pendingTimers()).toBe(1)
  })

  it('fires a timer set by another timer when it falls due within the same advance', async () => {
    const clock = fakeClock(START)
    const fired: number[] = []
    clock.timers.setTimeout(() => {
      fired.push(clock.now())
      clock.timers.setTimeout(() => fired.push(clock.now()), 100)
    }, 100)
    await clock.advance(250)
    expect(fired).toEqual([START + 100, START + 200])
  })

  it('does not fire a cleared timer', async () => {
    const clock = fakeClock(START)
    const fired = vi.fn()
    clock.timers.clearTimeout(clock.timers.setTimeout(fired, 100))
    await clock.advance(200)
    expect(fired).not.toHaveBeenCalled()
    expect(clock.pendingTimers()).toBe(0)
  })

  it('accepts delays above the 32-bit limit, like the kit timers', async () => {
    const clock = fakeClock(START)
    const fired = vi.fn()
    const delay = 40 * 24 * 60 * 60 * 1000
    clock.timers.setTimeout(fired, delay)
    await clock.advance(delay - 1)
    expect(fired).not.toHaveBeenCalled()
    await clock.advance(1)
    expect(fired).toHaveBeenCalledOnce()
  })

  it('advances until the wall clock reads a given time', async () => {
    const clock = fakeClock(START)
    await clock.advanceTo(START + 5000)
    expect(clock.now()).toBe(START + 5000)
  })

  it('does not run timers during sleep: only the wall clock moves', async () => {
    const clock = fakeClock(START)
    const fired = vi.fn()
    clock.timers.setTimeout(fired, 100)
    clock.sleep(60_000)
    expect(fired).not.toHaveBeenCalled()
    expect(clock.now()).toBe(START + 60_000)
    expect(clock.monotonicNow()).toBe(0)
    await clock.advance(100)
    expect(fired).toHaveBeenCalledOnce()
  })

  it('sets the wall clock without moving timers or the monotonic clock', async () => {
    const clock = fakeClock(START)
    const fired = vi.fn()
    clock.timers.setTimeout(fired, 100)
    clock.setWall(START - 3_600_000)
    expect(clock.now()).toBe(START - 3_600_000)
    expect(clock.monotonicNow()).toBe(0)
    await clock.advance(100)
    expect(fired).toHaveBeenCalledOnce()
  })

  it("runs the clock-change hooks of the fake contexts given the clock, and awaits them", async () => {
    const clock = fakeClock(START)
    const first = fakeDesktopMainContext({}, { clock })
    const second = fakeDesktopMainContext({}, { clock })
    const calls: string[] = []
    first.onClockChange(async () => {
      await Promise.resolve()
      calls.push('first')
    })
    second.onClockChange(() => void calls.push('second'))

    await clock.clockChanged()
    expect(calls).toEqual(['first', 'second'])
    expect(first.hooks.clockChange).toHaveLength(1)
  })

  it('lets a fake context without a clock record clock-change hooks', () => {
    const ctx = fakeDesktopMainContext()
    const hook = (): void => {}
    ctx.onClockChange(hook)
    expect(ctx.hooks.clockChange).toEqual([hook])
  })
})
