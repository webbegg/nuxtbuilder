import { describe, expect, it, vi } from 'vitest'
import type { DesktopLifecycleHook, DesktopMainHandler } from '@nuxtbuilder/kit/main'
import { ALERT_ROUTE, CHANNELS, type AlertData } from './alert'
import { devSeedMeetings } from './dev-seed'
import { createGoogleCalendarMain } from './main'
import { createMeetingSet, type Meeting, type MeetingSet } from './meetings'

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

/** A fake plain storage, kept in `values` so a second plugin instance can share it. */
function fakeStorage(values = new Map<string, unknown>()) {
  return {
    values,
    get: vi.fn(async (key: string) => structuredClone(values.get(key))),
    set: vi.fn(async (key: string, value: unknown) => void values.set(key, structuredClone(value))),
    delete: vi.fn(async (key: string) => void values.delete(key))
  }
}

/** A fake main-module context recording every call. */
function fakeContext(storage = fakeStorage()) {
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
    storage
  }
}

/** Lets pending promise callbacks (such as storage writes) run. */
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

/**
 * A fake clock. `now` is the wall clock; timers run on a separate monotonic clock, like
 * Node's: `advance` lets time pass while awake (both clocks move, due timers fire in
 * order), `sleep` moves only the wall clock (timers do not run during sleep), and
 * `setWall` changes the wall clock as a user or NTP would. `clockChanged` reports a
 * clock or time zone change to whoever watches the clock.
 */
function fakeClock(start = NOW) {
  let wall = start
  let monotonic = 0
  let nextId = 1
  const timers = new Map<number, { at: number; fn: () => void }>()
  const watchers = new Set<() => void>()
  const nextTimer = (until: number) =>
    [...timers.entries()]
      .filter(([, timer]) => timer.at <= until)
      .sort(([, a], [, b]) => a.at - b.at)[0]
  return {
    now: () => wall,
    timers: {
      setTimeout: (fn: () => void, ms: number) => {
        // Node fires a longer delay after 1 ms instead, which would spin.
        if (ms > 2 ** 31 - 1) throw new Error(`setTimeout delay too long: ${ms}`)
        const id = nextId++
        timers.set(id, { at: monotonic + Math.max(0, ms), fn })
        return id
      },
      clearTimeout: (id: unknown) => void timers.delete(id as number)
    },
    watchClock: (listener: () => void) => {
      watchers.add(listener)
      return () => void watchers.delete(listener)
    },
    async advance(ms: number) {
      const until = monotonic + ms
      for (let entry = nextTimer(until); entry; entry = nextTimer(until)) {
        const [id, timer] = entry
        wall += timer.at - monotonic
        monotonic = timer.at
        timers.delete(id)
        timer.fn()
        await flush()
      }
      wall += until - monotonic
      monotonic = until
      await flush()
    },
    /** Advances until the wall clock reads `at`. */
    async advanceTo(at: number) {
      await this.advance(at - wall)
    },
    sleep(ms: number) {
      wall += ms
    },
    setWall(at: number) {
      wall = at
    },
    async clockChanged() {
      for (const watcher of [...watchers]) watcher()
      await flush()
    },
    pendingTimers: () => timers.size,
    watching: () => watchers.size
  }
}

type FakeClock = ReturnType<typeof fakeClock>

/** Registers the plugin with `meetings`, runs its start hook and returns the context. */
async function started(
  meetings: readonly Meeting[] | MeetingSet,
  options: {
    clock?: FakeClock
    storage?: ReturnType<typeof fakeStorage>
    log?: Pick<Console, 'error'>
  } = {}
) {
  const clock = options.clock ?? fakeClock()
  const ctx = fakeContext(options.storage)
  await createGoogleCalendarMain({
    meetings,
    now: clock.now,
    timers: clock.timers,
    watchClock: clock.watchClock,
    log: options.log ?? { error: vi.fn() }
  })(ctx)
  for (const [hook] of ctx.onStart.mock.calls) await hook()
  const handlers = new Map(ctx.handle.mock.calls)
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!(EVENT, ...args)
  const resume = async () => {
    for (const [hook] of ctx.onResume.mock.calls) await hook()
  }
  const stop = async () => {
    for (const [hook] of ctx.onStop.mock.calls) await hook()
  }
  return { ctx, call, resume, stop, clock }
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
    expect(ctx.handle.mock.calls.map(([channel]) => channel)).toEqual(
      expect.arrayContaining([CHANNELS.alert, CHANNELS.join, CHANNELS.dismiss])
    )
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
    const { ctx, call, clock } = await started([standup, later])
    await call(CHANNELS.dismiss)
    await clock.advanceTo(later.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, listed(later))
  })
})

describe('google-calendar main module: timing', () => {
  it("opens the alert exactly 60 seconds before a meeting's start", async () => {
    const { ctx, clock } = await started([later])
    await clock.advanceTo(later.start - MINUTE - 1)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advance(1)
    expect(clock.now()).toBe(later.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(later))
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
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(farOff))
  })
})

describe('google-calendar main module: grouping', () => {
  const at = (id: string, start: number): Meeting => ({ ...later, id, start, end: start + 30 * MINUTE })

  it('lists meetings due at the same moment in one alert', async () => {
    const a = at('a', NOW + 5 * MINUTE)
    const b = at('b', NOW + 5 * MINUTE)
    const { ctx, clock } = await started([a, b])
    await clock.advanceTo(a.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(a, b))
  })

  it('adds a meeting that becomes due to the open alert', async () => {
    const first = at('first', NOW + 5 * MINUTE)
    const second = at('second', NOW + 8 * MINUTE)
    const { ctx, call, clock } = await started([first, second])
    await clock.advanceTo(first.start - MINUTE)
    await clock.advanceTo(second.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(first))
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
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(overSleep))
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
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(later))
  })

  it('does not alert early when the clock is set back', async () => {
    const { ctx, clock } = await started([later])
    clock.setWall(NOW - 60 * MINUTE)
    await clock.clockChanged()
    await clock.advanceTo(later.start - MINUTE - 1)
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    await clock.advance(1)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(later))
  })

  it('stops watching the clock and planning when the app quits', async () => {
    const { ctx, stop, clock } = await started([later])
    expect(clock.watching()).toBe(1)
    await stop()
    expect(clock.watching()).toBe(0)
    expect(clock.pendingTimers()).toBe(0)
    await clock.advanceTo(later.start)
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
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(standup))
    await clock.advanceTo(later.start - MINUTE)
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(later, standup))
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
    expect(ctx.alerts.update).toHaveBeenLastCalledWith(listed(moved, review))
  })

  it('alerts a meeting moved earlier at its new alert time, not its old one', async () => {
    const meetings = createMeetingSet([later])
    const { ctx, clock } = await started(meetings)
    const moved = { ...later, start: NOW + 5 * MINUTE }
    meetings.replace([moved])
    await clock.advanceTo(moved.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(moved))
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

  it('alerts a dismissed meeting again once it moves to another start', async () => {
    const meetings = createMeetingSet([standup])
    const { ctx, call, clock } = await started(meetings)
    await call(CHANNELS.dismiss)
    const moved = { ...standup, start: NOW + 20 * MINUTE, end: NOW + 40 * MINUTE }
    meetings.replace([moved])
    await clock.advanceTo(moved.start - MINUTE)
    expect(ctx.alerts.open).toHaveBeenLastCalledWith(ALERT_ROUTE, listed(moved))
  })

  it('does not alert a dismissed meeting again when only its end moves later', async () => {
    const meetings = createMeetingSet([standup])
    const { ctx, call, clock } = await started(meetings)
    await call(CHANNELS.dismiss)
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
  const storedIds = (storage: ReturnType<typeof fakeStorage>) =>
    Object.keys((storage.values.get('handled') as object | undefined) ?? {})

  it.each([
    ['joined', (call: (channel: string, ...args: unknown[]) => unknown) => call(CHANNELS.join, 'standup')],
    ['dismissed', (call: (channel: string, ...args: unknown[]) => unknown) => call(CHANNELS.dismiss)]
  ])('does not alert a %s meeting again after a restart', async (_case, handleIt) => {
    const storage = fakeStorage()
    const first = await started([standup], { storage })
    await handleIt(first.call)
    await first.stop()

    const second = await started([standup], { storage, clock: fakeClock(NOW + MINUTE) })
    expect(second.ctx.alerts.open).not.toHaveBeenCalled()
    expect(await second.call(CHANNELS.alert)).toEqual({ meetings: [] })
  })

  it('still alerts the meetings that were not handled after a restart', async () => {
    const storage = fakeStorage()
    const first = await started([standup, review], { storage })
    await first.call(CHANNELS.join, 'standup')

    const second = await started([standup, review], { storage })
    expect(second.ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(review))
  })

  it('drops the record of a handled meeting once the meeting ends', async () => {
    const storage = fakeStorage()
    const { call, clock } = await started([standup, review], { storage })
    await call(CHANNELS.dismiss)
    expect(storedIds(storage).sort()).toEqual(['review', 'standup'])
    await clock.advanceTo(standup.end)
    expect(storedIds(storage)).toEqual(['review'])
    await clock.advanceTo(review.end)
    expect(storedIds(storage)).toEqual([])
  })

  it('drops records of meetings that ended while the app was not running', async () => {
    const storage = fakeStorage()
    const first = await started([standup], { storage })
    await first.call(CHANNELS.dismiss)
    await first.stop()

    await started([], { storage, clock: fakeClock(standup.end) })
    expect(storedIds(storage)).toEqual([])
  })

  it('starts and alerts as usual when the stored records cannot be read', async () => {
    const storage = fakeStorage()
    storage.get.mockRejectedValueOnce(new Error('disk on fire'))
    const log = { error: vi.fn() }
    const { ctx } = await started([standup], { storage, log })
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(standup))
    expect(log.error).toHaveBeenCalledWith(
      expect.stringContaining('google-calendar'),
      expect.objectContaining({ message: 'disk on fire' })
    )
  })

  it('ignores stored records it does not understand', async () => {
    const storage = fakeStorage(new Map([['handled', ['standup']]]))
    const { ctx } = await started([standup], { storage })
    expect(ctx.alerts.open).toHaveBeenCalledExactlyOnceWith(ALERT_ROUTE, listed(standup))
  })

  it('still joins and dismisses when the records cannot be saved', async () => {
    const storage = fakeStorage()
    storage.set.mockRejectedValue(new Error('read-only disk'))
    const log = { error: vi.fn() }
    const { ctx, call } = await started([standup, review], { storage, log })
    await call(CHANNELS.join, 'standup')
    expect(ctx.alerts.update).toHaveBeenCalledExactlyOnceWith(listed(review))
    await call(CHANNELS.dismiss)
    expect(ctx.alerts.close).toHaveBeenCalledOnce()
    expect(log.error).toHaveBeenCalledWith(
      expect.stringContaining('google-calendar'),
      expect.objectContaining({ message: 'read-only disk' })
    )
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
