import { describe, expect, it, vi } from 'vitest'
import { fakeClock, fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createGoogleCalendarMain } from './main'
import type { Meeting } from './meetings'

const NOW = Date.UTC(2026, 10, 6, 9, 0)
const MINUTE = 60_000
const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }

const planning: Meeting = {
  id: 'planning',
  title: 'Planning',
  start: NOW + 10 * MINUTE,
  end: NOW + 40 * MINUTE,
  organizer: 'ada@example.com',
  videoUrl: 'https://meet.google.com/planning'
}

async function started(meetings: readonly Meeting[], reminders?: unknown) {
  const storedValues = new Map<string, unknown>()
  if (reminders !== undefined) storedValues.set('reminders', reminders)
  const clock = fakeClock(NOW)
  const ctx = fakeDesktopMainContext(
    {
      alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
      openExternal: vi.fn<(url: string) => Promise<void>>(async () => {})
    },
    { storedValues, clock }
  )
  await createGoogleCalendarMain({ meetings, now: clock.now, timers: clock.timers, log: { error: vi.fn() } })(ctx)
  for (const hook of ctx.hooks.start) await hook()
  const call = (channel: string, ...args: unknown[]) => ctx.handlers.get(channel)!(EVENT, ...args)
  return { ctx, clock, call, storedValues }
}

describe('google-calendar reminder settings channels', () => {
  it('answers the defaults: no notification, the alert one minute before', async () => {
    const { call } = await started([])
    expect(await call('plugin:google-calendar:reminder-settings')).toEqual({ notify: false, notifyMinutes: 5, alertMinutes: 1 })
  })

  it('saves valid settings and answers them', async () => {
    const { call, storedValues } = await started([])
    const settings = { notify: true, notifyMinutes: 10, alertMinutes: 2 }
    expect(await call('plugin:google-calendar:set-reminder-settings', settings)).toEqual(settings)
    expect(storedValues.get('reminders')).toEqual(settings)
  })

  it('refuses invalid settings, storing nothing', async () => {
    const { call, storedValues } = await started([])
    await expect(call('plugin:google-calendar:set-reminder-settings', { notify: true, notifyMinutes: 7, alertMinutes: 1 })).rejects.toThrow(
      'Plugin "google-calendar" cannot save the reminder settings: The notification minutes must be one of 1, 5, 10, 15, 30.'
    )
    expect(storedValues.has('reminders')).toBe(false)
  })
})

describe('google-calendar fullscreen alert lead', () => {
  it('opens the alert the saved number of minutes before the meeting', async () => {
    const { ctx, clock } = await started([planning], { notify: false, notifyMinutes: 5, alertMinutes: 5 })
    await clock.advanceTo(planning.start - 5 * MINUTE - 1)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advanceTo(planning.start - 5 * MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledTimes(1)
  })

  it('still opens it one minute before by default', async () => {
    const { ctx, clock } = await started([planning])
    await clock.advanceTo(planning.start - 2 * MINUTE)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advanceTo(planning.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledTimes(1)
  })

  it('re-plans when the lead changes', async () => {
    const { ctx, clock, call } = await started([planning])
    await clock.advanceTo(planning.start - 4 * MINUTE)
    await call('plugin:google-calendar:set-reminder-settings', { notify: false, notifyMinutes: 5, alertMinutes: 5 })
    expect(ctx.alerts.open).toHaveBeenCalledTimes(1)
  })
})

describe('google-calendar meeting notification', () => {
  const ON = { notify: true, notifyMinutes: 5, alertMinutes: 1 }

  it('shows one OS notification the chosen minutes before the meeting', async () => {
    const { ctx, clock } = await started([planning], ON)
    await clock.advanceTo(planning.start - 5 * MINUTE - 1)
    expect(ctx.notifications).toEqual([])
    await clock.advanceTo(planning.start - 5 * MINUTE)
    expect(ctx.notifications).toEqual([{ title: 'Planning', body: 'Starts in 5 minutes', onClick: expect.any(Function) }])
    await clock.advanceTo(planning.start - 2 * MINUTE)
    expect(ctx.notifications).toHaveLength(1)
  })

  it('joins the meeting when clicked, so its fullscreen alert does not open', async () => {
    const { ctx, clock } = await started([planning], ON)
    await clock.advanceTo(planning.start - 5 * MINUTE)
    await ctx.notifications[0]!.onClick!()
    expect(ctx.openExternal).toHaveBeenCalledWith(planning.videoUrl)
    await clock.advanceTo(planning.start)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
  })

  it('opens the meeting’s calendar page when it has no video link', async () => {
    const calendarUrl = 'https://calendar.google.com/calendar/event?eid=abc'
    const { ctx, clock } = await started([{ ...planning, videoUrl: undefined, calendarUrl }], ON)
    await clock.advanceTo(planning.start - 5 * MINUTE)
    await ctx.notifications[0]!.onClick!()
    expect(ctx.openExternal).toHaveBeenCalledWith(calendarUrl)
  })

  it('says how soon it starts when the app starts inside the window, and nothing for a meeting that started', async () => {
    const soon = { ...planning, id: 'soon', title: 'Soon', start: NOW + 3 * MINUTE }
    const running = { ...planning, id: 'running', title: 'Running', start: NOW - MINUTE }
    const { ctx } = await started([soon, running], ON)
    expect(ctx.notifications.map(({ title, body }) => [title, body])).toEqual([['Soon', 'Starts in 3 minutes']])
  })

  it('shows nothing while the switch is off', async () => {
    const { ctx, clock } = await started([planning], { ...ON, notify: false })
    await clock.advanceTo(planning.start)
    expect(ctx.notifications).toEqual([])
  })

  it('shows nothing for a meeting already handled', async () => {
    const { ctx, clock, call } = await started([planning], { ...ON, alertMinutes: 10 })
    expect(ctx.alerts.open).toHaveBeenCalledTimes(1)
    await call('plugin:google-calendar:dismiss', 'planning')
    await clock.advanceTo(planning.start - 5 * MINUTE)
    expect(ctx.notifications).toEqual([])
  })
})
