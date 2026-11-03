import { describe, expect, it, vi } from 'vitest'
import type { DesktopLifecycleHook, DesktopMainHandler } from '@nuxtbuilder/kit/main'
import { ALERT_ROUTE, CHANNELS, type AlertData } from './alert'
import { devSeedMeetings } from './dev-seed'
import { createGoogleCalendarMain } from './main'
import type { Meeting } from './meetings'

const NOW = Date.UTC(2026, 10, 3, 9, 59, 30)
const MINUTE = 60_000
const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/google-calendar/alert' } }

const standup: Meeting = {
  id: 'standup',
  title: 'Daily standup',
  start: NOW + 30_000,
  end: NOW + 15 * MINUTE,
  organizer: 'ada@example.com',
  videoUrl: 'https://meet.google.com/abc-defg-hij'
}
const review: Meeting = {
  id: 'review',
  title: 'Design review',
  start: NOW + 30_000,
  end: NOW + 60 * MINUTE,
  organizer: 'grace@example.com'
}
const later: Meeting = {
  id: 'later',
  title: 'Planning',
  start: NOW + 10 * MINUTE,
  end: NOW + 40 * MINUTE,
  organizer: 'ada@example.com',
  videoUrl: 'https://meet.google.com/later'
}

/** A fake main-module context recording every call. */
function fakeContext() {
  return {
    handle: vi.fn<(channel: string, handler: DesktopMainHandler) => void>(),
    onStart: vi.fn<(hook: DesktopLifecycleHook) => void>(),
    onStop: vi.fn<(hook: DesktopLifecycleHook) => void>(),
    onResume: vi.fn<(hook: DesktopLifecycleHook) => void>(),
    tray: { set: vi.fn(), clear: vi.fn() },
    alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
    openExternal: vi.fn<(url: string) => Promise<void>>(async () => {}),
    signIn: vi.fn(),
    secrets: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
    storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
  }
}

/** Registers the plugin with `meetings`, runs its start hook and returns the context. */
async function started(meetings: readonly Meeting[], now = NOW) {
  const ctx = fakeContext()
  await createGoogleCalendarMain({ meetings, now: () => now })(ctx)
  for (const [hook] of ctx.onStart.mock.calls) await hook()
  const handlers = new Map(ctx.handle.mock.calls)
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(EVENT, ...args)
  const resume = async () => {
    for (const [hook] of ctx.onResume.mock.calls) await hook()
  }
  return { ctx, call, resume }
}

const listed = (...meetings: Meeting[]): AlertData => ({
  meetings: meetings.map(({ id, title, start, organizer, videoUrl }) => ({
    id,
    title,
    start,
    organizer,
    joinable: videoUrl !== undefined
  }))
})

describe('google-calendar main module: open', () => {
  it('handles its alert, join and dismiss channels', async () => {
    const { ctx } = await started([])
    expect(ctx.handle.mock.calls.map(([channel]) => channel)).toEqual([
      CHANNELS.alert,
      CHANNELS.join,
      CHANNELS.dismiss
    ])
  })

  it('opens one alert at start listing every due meeting, and no meeting that is not due', async () => {
    const { ctx } = await started([standup, review, later])
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(
      '/google-calendar/alert',
      listed(standup, review)
    )
    expect(ALERT_ROUTE).toBe('/google-calendar/alert')
  })

  it('lists a meeting from one minute before its start until its end', async () => {
    const at = (start: number, end: number): Meeting => ({ ...review, id: `${start}`, start, end })
    const due = [at(NOW + MINUTE, NOW + 2 * MINUTE), at(NOW - MINUTE, NOW + 1)]
    const notDue = [at(NOW + MINUTE + 1, NOW + 2 * MINUTE), at(NOW - 2 * MINUTE, NOW)]
    const { ctx } = await started([...due, ...notDue])
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(...due))
  })

  it('opens nothing when no meeting is due', async () => {
    const { ctx, call } = await started([later])
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    expect(await call(CHANNELS.alert)).toEqual({ meetings: [] })
  })

  it('answers the alert page with the data the alert shows, without video links', async () => {
    const { call } = await started([standup, review])
    const data = await call(CHANNELS.alert)
    expect(data).toEqual(listed(standup, review))
    expect(JSON.stringify(data)).not.toContain('meet.google.com')
  })
})

describe('google-calendar main module: Join', () => {
  it("opens the meeting's video link and removes it from the alert, which keeps the others", async () => {
    const { ctx, call } = await started([standup, review])
    await call(CHANNELS.join, 'standup')
    expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith('https://meet.google.com/abc-defg-hij')
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(review))
    expect(ctx.alerts.close).not.toHaveBeenCalled()
    expect(await call(CHANNELS.alert)).toEqual(listed(review))
  })

  it('closes the alert when it joins the last listed meeting', async () => {
    const { ctx, call } = await started([standup])
    await call(CHANNELS.join, 'standup')
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
  })

  it('marks the joined meeting handled, so it does not alert again', async () => {
    const { ctx, call, resume } = await started([standup, review])
    await call(CHANNELS.join, 'standup')
    ctx.alerts.open.mockClear()
    await resume()
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(review))
  })

  it('changes nothing when the browser cannot be opened', async () => {
    const { ctx, call } = await started([standup, review])
    ctx.openExternal.mockRejectedValueOnce(new Error('no browser'))
    await expect(call(CHANNELS.join, 'standup')).rejects.toThrow('no browser')
    expect(ctx.alerts.update).not.toHaveBeenCalled()
    expect(await call(CHANNELS.alert)).toEqual(listed(standup, review))
  })

  it.each([
    ['a meeting without a video link', 'review'],
    ['a meeting the alert does not list', 'later'],
    ['an unknown id', 'nope'],
    ['an argument that is not an id', 42]
  ])('refuses %s without opening anything', async (_case, id) => {
    const { ctx, call } = await started([standup, review, later])
    await expect(call(CHANNELS.join, id)).rejects.toThrow(/cannot join/)
    expect(ctx.openExternal).not.toHaveBeenCalled()
    expect(await call(CHANNELS.alert)).toEqual(listed(standup, review))
  })
})

describe('google-calendar main module: Dismiss', () => {
  it('marks every listed meeting handled and closes the alert', async () => {
    const { ctx, call, resume } = await started([standup, review])
    await call(CHANNELS.dismiss)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    expect(ctx.openExternal).not.toHaveBeenCalled()
    expect(await call(CHANNELS.alert)).toEqual({ meetings: [] })
    ctx.alerts.open.mockClear()
    await resume()
    expect(ctx.alerts.open).not.toHaveBeenCalled()
  })

  it('leaves meetings that were not listed to alert later', async () => {
    let now = NOW
    const ctx = fakeContext()
    await createGoogleCalendarMain({ meetings: [standup, later], now: () => now })(ctx)
    await ctx.onStart.mock.calls[0]![0]()
    await new Map(ctx.handle.mock.calls).get(CHANNELS.dismiss)!(EVENT)
    now = later.start - 30_000
    await ctx.onResume.mock.calls[0]![0]()
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, listed(later))
  })
})

describe('google-calendar dev seed', () => {
  it('seeds two meetings that are due at once, one of them joinable', async () => {
    const { ctx } = await started(devSeedMeetings(NOW))
    const [route, data] = ctx.alerts.open.mock.calls[0]!
    expect(route).toBe(ALERT_ROUTE)
    expect((data as AlertData).meetings.map(({ joinable }) => joinable)).toEqual([true, false])
  })
})
