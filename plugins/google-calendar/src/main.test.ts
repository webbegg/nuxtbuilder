import { describe, expect, it, vi } from 'vitest'
import { fakeClock as fakeClockAt, fakeDesktopMainContext, type FakeClock } from '@nuxtbuilder/kit/testing'
import { AGENDA_CHANNELS, type TodayAgenda } from './agenda'
import { ALERT_ROUTE, CHANNELS, SNOOZE_MINUTES, type AlertData } from './alert'
import { CALENDAR_CHANNELS } from './calendars'
import { devSeedMeetings } from './dev-seed'
import { createGoogleCalendarMain } from './main'
import { createMeetingSet, type Meeting, type MeetingSet } from './meetings'

const NOW = Date.UTC(2026, 10, 3, 9, 59, 30)
const MINUTE = 60_000
/** How the plugin opens its alert: over the whole display. */
const FULLSCREEN = { fullscreen: true }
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

/**
 * A fake main context; the alerts and the browser are mocks, and `storage` (spied on)
 * is backed by `storedValues`, so a second plugin instance can share it.
 */
function fakeContext(storedValues = new Map<string, unknown>(), clock?: FakeClock) {
  return fakeDesktopMainContext(
    {
      alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
      openExternal: vi.fn<(url: string) => Promise<void>>(async () => {})
    },
    { storedValues, spy: vi.fn, clock }
  )
}

/** A fake clock starting at `NOW` (the kit's `fakeClock`). */
const fakeClock = (start = NOW) => fakeClockAt(start)

/** Registers the plugin with `meetings`, runs its start hook and returns the context. */
async function started(
  meetings: readonly Meeting[] | MeetingSet,
  options: {
    clock?: FakeClock
    storedValues?: Map<string, unknown>
    /** A context from `fakeContext`, for a test that replaces its calls before the start. */
    ctx?: ReturnType<typeof fakeContext>
    log?: Pick<Console, 'error'>
  } = {}
) {
  const clock = options.clock ?? fakeClock()
  const ctx = options.ctx ?? fakeContext(options.storedValues, clock)
  await createGoogleCalendarMain({
    meetings,
    now: clock.now,
    timers: clock.timers,
    log: options.log ?? { error: vi.fn() }
  })(ctx)
  for (const hook of ctx.hooks.start) await hook()
  const handlers = ctx.handlers
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(EVENT, ...args)
  const resume = async () => {
    for (const hook of ctx.hooks.resume) await hook()
  }
  const stop = async () => {
    for (const hook of ctx.hooks.stop) await hook()
  }
  return { ctx, call, resume, stop, clock }
}

const listed = (...meetings: Meeting[]): AlertData => ({
  meetings: meetings.map(({ id, title, start, end, organizer, videoUrl }) => ({
    id,
    title,
    start,
    end,
    organizer,
    joinable: videoUrl !== undefined,
    links: [],
    calendarLink: false
  }))
})

describe('google-calendar main module: open', () => {
  it('handles its alert, join and dismiss channels', async () => {
    const { ctx } = await started([])
    expect([...ctx.handlers.keys()]).toEqual(
      expect.arrayContaining([CHANNELS.alert, CHANNELS.join, CHANNELS.dismiss, CHANNELS.snooze])
    )
  })

  it('opens one fullscreen alert at start listing every due meeting, and no meeting that is not due', async () => {
    const { ctx } = await started([standup, review, later])
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(
      '/google-calendar/alert',
      listed(standup, review),
      { fullscreen: true }
    )
    expect(ALERT_ROUTE).toBe('/google-calendar/alert')
  })

  it('lists a meeting from one minute before its start until its end', async () => {
    const at = (start: number, end: number): Meeting => ({ ...review, id: `${start}`, start, end })
    const [soon, ongoing] = [at(NOW + MINUTE, NOW + 2 * MINUTE), at(NOW - MINUTE, NOW + 1)]
    const notDue = [at(NOW + MINUTE + 1, NOW + 2 * MINUTE), at(NOW - 2 * MINUTE, NOW)]
    const { ctx } = await started([soon, ongoing, ...notDue])
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(ongoing, soon), FULLSCREEN)
  })

  it('lists the due meetings earliest first, whatever their order in the meeting set', async () => {
    const late = { ...review, id: 'late', start: NOW + 20_000, end: NOW + MINUTE }
    const early = { ...review, id: 'early', start: NOW - 20 * MINUTE, end: NOW + MINUTE }
    const { ctx } = await started([late, early])
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(early, late), FULLSCREEN)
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
    await resume()
    expect(ctx.alerts.open).toHaveBeenCalledOnce()
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(review))
    expect(await call(CHANNELS.alert)).toEqual(listed(review))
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

describe('google-calendar main module: OK', () => {
  it('marks only the shown meeting handled and keeps listing the others', async () => {
    const { ctx, call, resume } = await started([standup, review])
    await call(CHANNELS.dismiss, 'standup')
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(review))
    expect(ctx.alerts.close).not.toHaveBeenCalled()
    expect(ctx.openExternal).not.toHaveBeenCalled()
    await resume()
    expect(await call(CHANNELS.alert)).toEqual(listed(review))
  })

  it('closes the alert once the last listed meeting is handled', async () => {
    const { ctx, call, resume } = await started([standup, review])
    await call(CHANNELS.dismiss, 'standup')
    await call(CHANNELS.dismiss, 'review')
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    expect(await call(CHANNELS.alert)).toEqual({ meetings: [] })
    ctx.alerts.open.mockClear()
    await resume()
    expect(ctx.alerts.open).not.toHaveBeenCalled()
  })

  it('leaves meetings that were not listed to alert later', async () => {
    const { ctx, call, clock } = await started([standup, later])
    await call(CHANNELS.dismiss, 'standup')
    await clock.advanceTo(later.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, listed(later), FULLSCREEN)
  })

  it.each([
    ['a meeting the alert does not list', 'later'],
    ['an unknown id', 'nope'],
    ['no id', undefined],
    ['an argument that is not an id', 42]
  ])('refuses %s without handling anything', async (_case, id) => {
    const { call } = await started([standup, review, later])
    await expect(call(CHANNELS.dismiss, id)).rejects.toThrow(/cannot handle .*: it is not a listed meeting/)
    expect(await call(CHANNELS.alert)).toEqual(listed(standup, review))
  })
})

describe('google-calendar main module: Snooze', () => {
  it.each(SNOOZE_MINUTES)('hides the shown meeting for %i minutes, then alerts it again', async (minutes) => {
    const long = { ...review, id: 'long', videoUrl: undefined }
    const { ctx, call, clock } = await started([long])
    await call(CHANNELS.snooze, 'long', minutes)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    expect(await call(CHANNELS.alert)).toEqual({ meetings: [] })
    await clock.advanceTo(NOW + minutes * MINUTE - 1)
    expect(ctx.alerts.open).toHaveBeenCalledOnce()
    await clock.advance(1)
    expect(ctx.alerts.open).toHaveBeenCalledTimes(2)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, listed(long), FULLSCREEN)
  })

  it('hides only the snoozed meeting and keeps listing the others', async () => {
    const { ctx, call } = await started([standup, review])
    await call(CHANNELS.snooze, 'standup', 1)
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(review))
    expect(ctx.alerts.close).not.toHaveBeenCalled()
  })

  it('hides the meeting until its start with Until Event', async () => {
    const { ctx, call, clock } = await started([standup])
    await call(CHANNELS.snooze, 'standup', 'start')
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    await clock.advanceTo(standup.start - 1)
    expect(ctx.alerts.open).toHaveBeenCalledOnce()
    await clock.advance(1)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, listed(standup), FULLSCREEN)
  })

  it('refuses Until Event once the meeting started', async () => {
    const { call } = await started([standup], { clock: fakeClock(standup.start) })
    await expect(call(CHANNELS.snooze, 'standup', 'start')).rejects.toThrow(
      'Plugin "google-calendar" cannot snooze "standup" until it starts: it already started.'
    )
    expect(await call(CHANNELS.alert)).toEqual(listed(standup))
  })

  it('does not alert the meeting again when the snooze reaches its end', async () => {
    const storedValues = new Map<string, unknown>()
    const { ctx, call, clock } = await started([standup], { storedValues })
    await call(CHANNELS.snooze, 'standup', 30)
    expect(storedValues.get('handled')).toEqual({ standup: { end: standup.end } })
    await clock.advanceTo(standup.end - 1)
    expect(ctx.alerts.open).toHaveBeenCalledOnce()
  })

  it('keeps the snooze across a restart', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await started([standup], { storedValues })
    await first.call(CHANNELS.snooze, 'standup', 5)
    await first.stop()
    expect(storedValues.get('handled')).toEqual({ standup: { end: standup.end, until: NOW + 5 * MINUTE } })

    const clock = fakeClock(NOW + MINUTE)
    const second = await started([standup], { storedValues, clock })
    expect(second.ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advanceTo(NOW + 5 * MINUTE)
    expect(second.ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(standup), FULLSCREEN)
  })

  it('forgets the snooze once it is over, so OK then handles the meeting for good', async () => {
    const storedValues = new Map<string, unknown>()
    const { ctx, call, clock } = await started([standup], { storedValues })
    await call(CHANNELS.snooze, 'standup', 1)
    await clock.advanceTo(NOW + MINUTE)
    expect(storedValues.get('handled')).toEqual({})
    await call(CHANNELS.dismiss, 'standup')
    expect(storedValues.get('handled')).toEqual({ standup: { end: standup.end } })
    await clock.advanceTo(standup.end - 1)
    expect(ctx.alerts.open).toHaveBeenCalledTimes(2)
  })

  it('alerts a snoozed meeting that moved to a later start a minute before its new start', async () => {
    const meetings = createMeetingSet([standup])
    const { ctx, call, clock } = await started(meetings)
    await call(CHANNELS.snooze, 'standup', 1)
    const moved = { ...standup, start: NOW + 20 * MINUTE, end: NOW + 40 * MINUTE }
    meetings.replace([moved])
    await clock.advanceTo(moved.start - MINUTE - 1)
    expect(ctx.alerts.open).toHaveBeenCalledOnce()
    await clock.advance(1)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, listed(moved), FULLSCREEN)
  })

  it.each([
    ['a meeting the alert does not list', 'later', 5],
    ['an unknown id', 'nope', 5],
    ['a duration it does not offer', 'standup', 2],
    ['a duration that is not a number', 'standup', '5'],
    ['a negative duration', 'standup', -1],
    ['no duration', 'standup', undefined]
  ])('refuses %s without snoozing anything', async (_case, id, minutes) => {
    const storedValues = new Map<string, unknown>()
    const { call } = await started([standup, review, later], { storedValues })
    await expect(call(CHANNELS.snooze, id, minutes)).rejects.toThrow(/Plugin "google-calendar" cannot snooze/)
    expect(await call(CHANNELS.alert)).toEqual(listed(standup, review))
    expect(storedValues.get('handled')).toBeUndefined()
  })

  it('says no duration was given when the snooze has none', async () => {
    const { call } = await started([standup, review, later])
    await expect(call(CHANNELS.snooze, 'standup')).rejects.toThrow(
      'Plugin "google-calendar" cannot snooze "standup": no duration given; it snoozes for 1, 5, 10, 15, 30 minutes or until the start.'
    )
  })
})

describe('google-calendar main module: test alert', () => {
  /** The test meeting as the alert shows it, for a test sent at `at`. */
  const testAlert = (at = NOW) => ({
    id: `test-${at}`,
    title: 'Test alert',
    start: at + MINUTE,
    end: at + 16 * MINUTE,
    organizer: 'Settings',
    joinable: false,
    links: [],
    calendarLink: false,
    description: 'A sample meeting, to see how alerts look. Choose OK to close it.'
  })

  it('opens the fullscreen alert with a sample meeting starting in one minute', async () => {
    const { ctx, call } = await started([])
    await call(CHANNELS.test)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, { meetings: [testAlert()] }, FULLSCREEN)
  })

  it('lists the sample meeting with the due meetings, earliest first', async () => {
    const { ctx, call } = await started([standup])
    await call(CHANNELS.test)
    const [shown] = listed(standup).meetings
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith({ meetings: [shown, testAlert()] })
  })

  it("leaves the agenda and the tray's next meeting as they are", async () => {
    const { ctx, call } = await started([later])
    const agenda = await call(AGENDA_CHANNELS.today)
    const tray = ctx.trayItems
    await call(CHANNELS.test)
    expect(await call(AGENDA_CHANNELS.today)).toEqual(agenda)
    expect(ctx.trayItems).toEqual(tray)
  })

  it('closes on OK, and a second test opens a new sample meeting', async () => {
    const { ctx, call, clock } = await started([])
    await call(CHANNELS.test)
    await call(CHANNELS.dismiss, testAlert().id)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    await clock.advance(1000)
    await call(CHANNELS.test)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, { meetings: [testAlert(NOW + 1000)] }, FULLSCREEN)
  })

  it('snoozes like a meeting: hidden for a minute, then shown again', async () => {
    const { ctx, call, clock } = await started([])
    await call(CHANNELS.test)
    await call(CHANNELS.snooze, testAlert().id, 1)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    await clock.advance(MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledTimes(2)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, { meetings: [testAlert()] }, FULLSCREEN)
  })

  it('leaves the alert at its end', async () => {
    const { ctx, call, clock } = await started([])
    await call(CHANNELS.test)
    await clock.advanceTo(testAlert().end)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
  })
})

describe('google-calendar main module: timing', () => {
  it("opens the alert exactly 60 seconds before a meeting's start", async () => {
    const { ctx, clock } = await started([later])
    await clock.advanceTo(later.start - MINUTE - 1)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advance(1)
    expect(clock.now()).toBe(later.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(later), FULLSCREEN)
  })
})

describe('google-calendar main module: far-off meetings', () => {
  it('alerts on time for a meeting further away than the longest timer delay', async () => {
    const start = NOW + 40 * 24 * 60 * MINUTE
    const farOff = { ...later, id: 'far-off', start, end: start + 30 * MINUTE }
    const { ctx, clock } = await started([farOff])
    await clock.advanceTo(start - MINUTE - 1)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advance(1)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(farOff), FULLSCREEN)
  })
})

describe('google-calendar main module: grouping', () => {
  const at = (id: string, start: number): Meeting => ({ ...later, id, start, end: start + 30 * MINUTE })

  it('lists meetings due at the same moment in one alert', async () => {
    const a = at('a', NOW + 5 * MINUTE)
    const b = at('b', NOW + 5 * MINUTE)
    const { ctx, clock } = await started([a, b])
    await clock.advanceTo(a.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(a, b), FULLSCREEN)
  })

  it('adds a meeting that becomes due to the open alert', async () => {
    const first = at('first', NOW + 5 * MINUTE)
    const second = at('second', NOW + 8 * MINUTE)
    const { ctx, call, clock } = await started([first, second])
    await clock.advanceTo(first.start - MINUTE)
    await clock.advanceTo(second.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(first), FULLSCREEN)
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(first, second))
    expect(await call(CHANNELS.alert)).toEqual(listed(first, second))
  })

  it('removes a meeting from the alert when it ends, and closes the alert when it is empty', async () => {
    const short = { ...at('short', NOW + 5 * MINUTE), end: NOW + 10 * MINUTE }
    const long = at('long', NOW + 5 * MINUTE)
    const { ctx, clock } = await started([short, long])
    await clock.advanceTo(short.end)
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(long))
    await clock.advanceTo(long.end)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    expect(clock.pendingTimers()).toBe(0)
  })
})

describe('google-calendar main module: sleep and clock changes', () => {
  const meeting = (id: string, start: number, end: number): Meeting => ({ ...later, id, start, end })
  const overSleep = meeting('over-sleep', NOW + 5 * MINUTE, NOW + 35 * MINUTE)
  const endedInSleep = meeting('ended-in-sleep', NOW + 10 * MINUTE, NOW + 20 * MINUTE)
  const afterSleep = meeting('after-sleep', NOW + 30 * MINUTE, NOW + 60 * MINUTE)

  it('on wake, alerts every meeting whose alert time passed during sleep and has not ended', async () => {
    const { ctx, resume, clock } = await started([overSleep, endedInSleep, afterSleep])
    clock.sleep(25 * MINUTE)
    await resume()
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(overSleep), FULLSCREEN)
  })

  it('after wake, alerts the next meeting on time, not on the timer set before sleep', async () => {
    const { ctx, resume, clock } = await started([overSleep, afterSleep])
    clock.sleep(25 * MINUTE)
    await resume()
    await clock.advanceTo(afterSleep.start - MINUTE - 1)
    expect(ctx.alerts.update).not.toHaveBeenCalled()
    await clock.advance(1)
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(overSleep, afterSleep))
  })

  it('alerts right away, not late, when the clock is set forward past an alert time', async () => {
    const { ctx, clock } = await started([later])
    clock.setWall(later.start - 30_000)
    await clock.clockChanged()
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(later), FULLSCREEN)
  })

  it('does not alert early when the clock is set back', async () => {
    const { ctx, clock } = await started([later])
    clock.setWall(NOW - 60 * MINUTE)
    await clock.clockChanged()
    await clock.advanceTo(later.start - MINUTE - 1)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advance(1)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(later), FULLSCREEN)
  })

  it('stops planning when the app quits, even on a later clock change', async () => {
    const { ctx, stop, clock } = await started([later])
    await stop()
    expect(clock.pendingTimers()).toBe(0)
    clock.setWall(later.start)
    await clock.clockChanged()
    expect(clock.pendingTimers()).toBe(0)
    await clock.advanceTo(later.start + MINUTE)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
  })
})

describe('google-calendar main module: meeting set changes', () => {
  it('alerts a meeting added while running: right away when due, else at its alert time', async () => {
    const meetings = createMeetingSet([])
    const { ctx, clock } = await started(meetings)
    meetings.replace([later])
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    meetings.replace([later, standup])
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(standup), FULLSCREEN)
    await clock.advanceTo(later.start - MINUTE)
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(standup, later))
  })

  it('takes a listed meeting off the alert when it moves later, and alerts it at its new time', async () => {
    const meetings = createMeetingSet([standup, review])
    const { ctx, clock } = await started(meetings)
    const moved = { ...standup, start: NOW + 20 * MINUTE, end: NOW + 40 * MINUTE }
    meetings.replace([moved, review])
    expect(ctx.alerts.update).toHaveBeenLastCalledWith(listed(review))
    await clock.advanceTo(moved.start - MINUTE - 1)
    expect(ctx.alerts.update).toHaveBeenCalledOnce()
    await clock.advance(1)
    expect(ctx.alerts.update).toHaveBeenLastCalledWith(listed(review, moved))
  })

  it('alerts a meeting moved earlier at its new alert time, not its old one', async () => {
    const meetings = createMeetingSet([later])
    const { ctx, clock } = await started(meetings)
    const moved = { ...later, start: NOW + 5 * MINUTE }
    meetings.replace([moved])
    await clock.advanceTo(moved.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(moved), FULLSCREEN)
  })

  it('takes a removed meeting off the alert and closes it when it is empty', async () => {
    const meetings = createMeetingSet([standup, review])
    const { ctx } = await started(meetings)
    meetings.replace([review])
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(review))
    meetings.replace([])
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
  })

  it('never alerts a meeting removed before its alert time', async () => {
    const meetings = createMeetingSet([later])
    const { ctx, clock } = await started(meetings)
    meetings.replace([])
    await clock.advanceTo(later.end)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    expect(clock.pendingTimers()).toBe(0)
  })

  it('does not alert a dismissed meeting again when it moves to another start', async () => {
    const meetings = createMeetingSet([standup])
    const { ctx, call, clock } = await started(meetings)
    await call(CHANNELS.dismiss, 'standup')
    const moved = { ...standup, start: NOW + 20 * MINUTE, end: NOW + 40 * MINUTE }
    meetings.replace([moved])
    await clock.advanceTo(moved.start)
    expect(ctx.alerts.open).toHaveBeenCalledOnce()
    expect(await call(CHANNELS.alert)).toEqual({ meetings: [] })
  })

  it('does not alert a joined meeting again after a restart when it moved to another start', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await started([standup], { storedValues })
    await first.call(CHANNELS.join, 'standup')
    await first.stop()

    const moved = { ...standup, start: NOW + 20 * MINUTE, end: NOW + 40 * MINUTE }
    const second = await started([moved], { storedValues, clock: fakeClock(moved.start) })
    expect(second.ctx.alerts.open).not.toHaveBeenCalled()
  })

  it('does not alert a dismissed meeting again when only its end moves later', async () => {
    const meetings = createMeetingSet([standup])
    const { ctx, call, clock } = await started(meetings)
    await call(CHANNELS.dismiss, 'standup')
    meetings.replace([{ ...standup, end: standup.end + 30 * MINUTE }])
    await clock.advanceTo(standup.end + 10 * MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledOnce()
  })

  it('ignores changes after the app quit', async () => {
    const meetings = createMeetingSet([])
    const { ctx, stop } = await started(meetings)
    await stop()
    meetings.replace([standup])
    expect(ctx.alerts.open).not.toHaveBeenCalled()
  })
})

describe('google-calendar main module: handled meetings across restarts', () => {
  /** The ids the plugin still keeps as handled, from its persisted storage. */
  const storedIds = (storedValues: Map<string, unknown>) =>
    Object.keys((storedValues.get('handled') as object | undefined) ?? {})

  it.each([
    ['joined', (call: (channel: string, ...args: unknown[]) => unknown) => call(CHANNELS.join, 'standup')],
    ['dismissed', (call: (channel: string, ...args: unknown[]) => unknown) => call(CHANNELS.dismiss, 'standup')]
  ])('does not alert a %s meeting again after a restart', async (_case, handleIt) => {
    const storedValues = new Map<string, unknown>()
    const first = await started([standup], { storedValues })
    await handleIt(first.call)
    await first.stop()

    const second = await started([standup], { storedValues, clock: fakeClock(NOW + MINUTE) })
    expect(second.ctx.alerts.open).not.toHaveBeenCalled()
    expect(await second.call(CHANNELS.alert)).toEqual({ meetings: [] })
  })

  it('keeps meetings handled that an earlier version stored', async () => {
    // The layout the plugin has written since handled meetings were first persisted: the
    // storage key `handled`, holding `{ [meeting id]: { end } }`. Users' records are stored so.
    const storedValues = new Map<string, unknown>([
      ['handled', { standup: { end: NOW + 15 * MINUTE } }]
    ])

    const { ctx, call } = await started([standup, review], { storedValues })

    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(review), FULLSCREEN)
    expect(await call(CHANNELS.alert)).toEqual(listed(review))
    expect(storedValues.get('handled')).toEqual({ standup: { end: NOW + 15 * MINUTE } })
  })

  it('still alerts the meetings that were not handled after a restart', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await started([standup, review], { storedValues })
    await first.call(CHANNELS.join, 'standup')

    const second = await started([standup, review], { storedValues })
    expect(second.ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(review), FULLSCREEN)
  })

  it('drops the record of a handled meeting once the meeting ends', async () => {
    const storedValues = new Map<string, unknown>()
    const { call, clock } = await started([standup, review], { storedValues })
    await call(CHANNELS.dismiss, 'standup')
    await call(CHANNELS.dismiss, 'review')
    expect(storedIds(storedValues).sort()).toEqual(['review', 'standup'])
    await clock.advanceTo(standup.end)
    expect(storedIds(storedValues)).toEqual(['review'])
    await clock.advanceTo(review.end)
    expect(storedIds(storedValues)).toEqual([])
  })

  it('drops the record of a moved handled meeting once the moved meeting ends', async () => {
    const storedValues = new Map<string, unknown>()
    const meetings = createMeetingSet([standup])
    const { call, clock } = await started(meetings, { storedValues })
    await call(CHANNELS.dismiss, 'standup')
    const moved = { ...standup, start: NOW + 20 * MINUTE, end: NOW + 40 * MINUTE }
    meetings.replace([moved])
    await clock.advanceTo(standup.end)
    expect(storedIds(storedValues)).toEqual(['standup'])
    await clock.advanceTo(moved.end)
    expect(storedIds(storedValues)).toEqual([])
  })

  it('drops records of meetings that ended while the app was not running', async () => {
    const storedValues = new Map<string, unknown>()
    const first = await started([standup], { storedValues })
    await first.call(CHANNELS.dismiss, 'standup')
    await first.stop()

    await started([], { storedValues, clock: fakeClock(standup.end) })
    expect(storedIds(storedValues)).toEqual([])
  })

  it('starts and alerts as usual when the stored records cannot be read', async () => {
    const ctx = fakeContext()
    vi.mocked(ctx.storage.get).mockRejectedValueOnce(new Error('disk on fire'))
    const log = { error: vi.fn() }
    await started([standup], { ctx, log })
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(standup), FULLSCREEN)
    expect(log.error).toHaveBeenCalledWith(
      expect.stringContaining('google-calendar'),
      expect.objectContaining({ message: 'disk on fire' })
    )
  })

  it.each([
    ['a list', ['standup']],
    ['a snooze without a time', { standup: { end: NOW + 15 * MINUTE, until: 'soon' } }]
  ])('ignores stored records it does not understand: %s', async (_case, value) => {
    const storedValues = new Map<string, unknown>([['handled', value]])
    const { ctx } = await started([standup], { storedValues })
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(standup), FULLSCREEN)
  })

  it('still joins and dismisses when the records cannot be saved', async () => {
    const ctx = fakeContext()
    vi.mocked(ctx.storage.set).mockRejectedValue(new Error('read-only disk'))
    const log = { error: vi.fn() }
    const { call } = await started([standup, review], { ctx, log })
    await call(CHANNELS.join, 'standup')
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(review))
    await call(CHANNELS.dismiss, 'review')
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    expect(log.error).toHaveBeenCalledWith(
      expect.stringContaining('google-calendar'),
      expect.objectContaining({ message: 'read-only disk' })
    )
  })
})

describe('google-calendar dev seed', () => {
  it('seeds one meeting with links, notes and a calendar page, and one without', async () => {
    const { ctx } = await started(devSeedMeetings(NOW))
    const [standupSeed, reviewSeed] = (ctx.alerts.open.mock.calls[0]![1] as AlertData).meetings
    expect(standupSeed).toMatchObject({ links: [expect.any(String), expect.any(String)], calendarLink: true, description: expect.any(String) })
    expect(reviewSeed).toMatchObject({ links: [], calendarLink: false })
    expect(reviewSeed).not.toHaveProperty('description')
  })

  it('seeds two meetings that are due at once, one of them joinable', async () => {
    const { ctx } = await started(devSeedMeetings(NOW))
    const [route, data] = ctx.alerts.open.mock.calls[0]!
    expect(route).toBe(ALERT_ROUTE)
    expect((data as AlertData).meetings.map(({ joinable }) => joinable)).toEqual([true, false])
  })
})

describe("google-calendar today's agenda, from given meetings", () => {
  it('lists the given meetings of today, and Join opens one and skips its alert', async () => {
    const { call, ctx } = await started([later])
    expect((await call(AGENDA_CHANNELS.today)) as TodayAgenda).toEqual({
      allDay: [],
      timed: [{ id: 'later', title: 'Planning', organizer: 'ada@example.com', start: later.start, end: later.end, joinable: true, status: 'next' }]
    })
    await call(AGENDA_CHANNELS.join, 'later')
    expect(ctx.openExternal).toHaveBeenCalledExactlyOnceWith('https://meet.google.com/later')
  })
})

describe('google-calendar calendar selection, from given meetings', () => {
  it('lists no calendars, and refuses a selection: it does not sync with Google Calendar', async () => {
    const { call } = await started([later])
    expect(await call(CALENDAR_CHANNELS.calendars)).toEqual([])
    await expect(call(CALENDAR_CHANNELS.select, [])).rejects.toThrow(
      'Plugin "google-calendar" cannot select calendars: it does not sync with Google Calendar.'
    )
  })

  it('shows special events in the agenda only, and refuses to change that: it does not sync with Google Calendar', async () => {
    const { call } = await started([later])
    expect(await call(CALENDAR_CHANNELS.specialEvents)).toBe('agenda')
    await expect(call(CALENDAR_CHANNELS.setSpecialEvents, 'hide')).rejects.toThrow(
      'Plugin "google-calendar" cannot set special events: it does not sync with Google Calendar.'
    )
  })
})

describe('google-calendar actions for the assistant', () => {
  it("answers today's or tomorrow's agenda, read-only, as the channels do", async () => {
    const { ctx, call } = await started([later])

    expect([...ctx.actions.values()].map(({ name, readOnly }) => [name, readOnly])).toEqual([['agenda', true]])
    expect(await ctx.runAction('agenda', {})).toEqual(await call(AGENDA_CHANNELS.today))
    expect(await ctx.runAction('agenda', { day: 'tomorrow' })).toEqual(await call(AGENDA_CHANNELS.tomorrow))
    await expect(ctx.runAction('agenda', { day: 'yesterday' })).rejects.toThrow()
  })
})
