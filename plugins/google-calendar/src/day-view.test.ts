import { describe, expect, it } from 'vitest'
import type { AgendaTimedEvent, AgendaStatus } from './agenda'
import { MIN_EVENT_PX, clockHour, daySummary, duration, eventBox, freeSpots, greeting, isDayDone, lanes, nowCard, splitDay } from './day-view'

// TZ is Europe/Madrid (vitest.config.ts): 2026-11-04 is UTC+1.
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = Date.UTC(2026, 10, 3, 23, 0) // 2026-11-04 00:00 local
const NEXT_DAY = DAY + 24 * HOUR
const at = (hour: number, minute = 0) => DAY + hour * HOUR + minute * MINUTE

const timed = (
  id: string,
  start: number,
  end: number,
  status: AgendaStatus = 'later',
  extra: Partial<AgendaTimedEvent> = {}
): AgendaTimedEvent => ({ id, title: id, organizer: '', start, end, joinable: true, status, ...extra })
const special = { special: true } as const

describe('google-calendar day view: bands above the grid and events in it', () => {
  it('puts all-day events and special events crossing the day edges in bands, the rest in the grid', () => {
    const view = splitDay(
      {
        allDay: [
          { id: 'home', title: 'Home', organizer: '', special: true },
          { id: 'trip', title: 'Trip', organizer: '' }
        ],
        timed: [
          timed('ooo-morning', at(-5), at(9, 30), 'finished', { ...special, title: 'Out of office' }),
          timed('daily', at(10), at(10, 15)),
          timed('focus', at(12), at(13, 30), 'later', { ...special, title: 'Focus time' }),
          timed('late', at(23, 45), at(24, 15)),
          timed('ooo-evening', at(18), at(33, 30), 'later', { ...special, title: 'Out of office' })
        ]
      },
      DAY
    )
    expect(view.bands).toEqual([
      { title: 'Home', count: 1 },
      { title: 'Trip', count: 1 },
      { title: 'Out of office', count: 1, until: at(9, 30) },
      { title: 'Out of office', count: 1, from: at(18) }
    ])
    // A regular event crossing midnight stays in the grid; a special one inside the day too.
    expect(view.grid.map((event) => event.id)).toEqual(['daily', 'focus', 'late'])
  })

  it('merges bands with the same title and span ("Out of office ×2")', () => {
    const view = splitDay(
      {
        allDay: [
          { id: 'a', title: 'Out of office', organizer: '', special: true },
          { id: 'b', title: 'Out of office', organizer: '', special: true }
        ],
        timed: [
          timed('x', at(-2), at(26), 'now', { ...special, title: 'Away' }),
          timed('y', at(-2), at(26), 'now', { ...special, title: 'Away' })
        ]
      },
      DAY
    )
    expect(view.bands).toEqual([
      { title: 'Out of office', count: 2 },
      { title: 'Away', count: 2 }
    ])
  })
})

describe('google-calendar day view: lanes for overlapping events', () => {
  it('puts events that overlap side by side, and a later one back in the first lane', () => {
    const placed = lanes([
      timed('ped', at(16, 30), at(17, 30)),
      timed('interview', at(16, 45), at(17, 15)),
      timed('third', at(17), at(17, 20)),
      timed('alone', at(18), at(19))
    ])
    expect(placed.map(({ event, lane, lanes }) => `${event.id}:${lane}/${lanes}`)).toEqual([
      'ped:0/3',
      'interview:1/3',
      'third:2/3',
      'alone:0/1'
    ])
  })

  it('reuses a lane once its event ended, within the same cluster', () => {
    const placed = lanes([timed('long', at(9), at(12)), timed('a', at(9), at(10)), timed('b', at(10), at(11))])
    expect(placed.map(({ event, lane, lanes }) => `${event.id}:${lane}/${lanes}`)).toEqual(['long:0/2', 'a:1/2', 'b:1/2'])
  })
})

describe('google-calendar day view: the Now / Next card', () => {
  it('shows the regular event under way, the others under way alongside, and the next one after it', () => {
    const card = nowCard([
      timed('ooo', at(-5), at(30), 'now', special),
      timed('pairing', at(9), at(11), 'now'),
      timed('standup', at(9, 30), at(10), 'now'),
      timed('review', at(10, 30), at(11), 'next')
    ])
    expect(card.hero?.id).toBe('pairing')
    expect(card.alongside.map((event) => event.id)).toEqual(['standup'])
    expect(card.then?.id).toBe('review')
  })

  it('shows the next regular event when none is under way, with the others starting then alongside', () => {
    const card = nowCard([
      timed('done', at(8), at(9), 'finished'),
      timed('a', at(10), at(11), 'next'),
      timed('b', at(10), at(10, 30), 'next'),
      timed('c', at(12), at(13), 'later')
    ])
    expect(card.hero?.id).toBe('a')
    expect(card.alongside.map((event) => event.id)).toEqual(['b'])
    expect(card.then).toBeUndefined()
  })

  it('shows nothing when only special events or finished ones are left', () => {
    const card = nowCard([timed('done', at(8), at(9), 'finished'), timed('ooo', at(18), at(33), 'later', special)])
    expect(card).toEqual({ hero: undefined, alongside: [], then: undefined })
  })
})

describe('google-calendar day view: whether the day is done', () => {
  it('is done once every regular event ended, a special one still under way included', () => {
    const events = [timed('daily', at(10), at(10, 15)), timed('ooo', at(18), at(33), 'later', special)]
    expect(isDayDone(events, at(10, 14))).toBe(false)
    expect(isDayDone(events, at(10, 15))).toBe(true)
    expect(isDayDone(events, at(21))).toBe(true)
  })

  it('is done on a day without any event', () => {
    expect(isDayDone([], at(8))).toBe(true)
  })

  it('on a day with only special events, is done once they ended, not from midnight', () => {
    const events = [timed('focus', at(10), at(12), 'later', special), timed('wfh', at(9), at(17), 'later', special)]
    expect(isDayDone(events, at(8))).toBe(false)
    expect(isDayDone(events, at(16, 59))).toBe(false)
    expect(isDayDone(events, at(17))).toBe(true)
  })

  it('on a day with only special events, is not done while one goes on past midnight', () => {
    expect(isDayDone([timed('ooo', at(18), at(33), 'later', special)], at(21))).toBe(false)
  })
})

describe('google-calendar day view: the day at a glance', () => {
  const events = [
    timed('daily', at(9, 30), at(9, 45)),
    timed('review', at(10), at(11)),
    timed('pairing', at(10, 30), at(11, 30)),
    timed('focus', at(12), at(13, 30), 'later', special),
    timed('1on1', at(15), at(16)),
    timed('ooo', at(17, 30), at(33), 'later', special)
  ]

  it('counts regular events and their time, overlaps merged, special events left out', () => {
    const summary = daySummary(events, DAY, DAY)
    expect(summary.meetings).toBe(4)
    expect(summary.inMeetings).toBe(15 * MINUTE + 90 * MINUTE + HOUR)
    expect(summary.busy).toEqual([
      [at(9, 30), at(9, 45)],
      [at(10), at(11, 30)],
      [at(15), at(16)]
    ])
  })

  it('lists free blocks of 30 minutes or more between 9:00 and 18:00, special events not free', () => {
    const summary = daySummary(events, DAY, DAY)
    // 9:00-9:30 and 11:30-12:00 are exactly 30 minutes; 9:45-10:00 is shorter.
    expect(summary.free).toEqual([
      [at(9), at(9, 30)],
      [at(11, 30), at(12)],
      [at(13, 30), at(15)],
      [at(16), at(17, 30)]
    ])
    expect(summary.freeTotal).toBe(4 * HOUR)
  })

  it('counts free time from `from` on, and an event crossing midnight only within the day', () => {
    const summary = daySummary([timed('night', at(-1), at(9, 40)), timed('late', at(17, 50), at(25))], DAY, at(14, 10))
    expect(summary.free).toEqual([[at(14, 10), at(17, 50)]])
    expect(summary.inMeetings).toBe(9 * HOUR + 40 * MINUTE + 6 * HOUR + 10 * MINUTE)
    expect(summary.busy).toEqual([
      [DAY, at(9, 40)],
      [at(17, 50), NEXT_DAY]
    ])
  })

  it('has no free time once 18:00 passed', () => {
    expect(daySummary([], DAY, at(18, 5))).toMatchObject({ free: [], freeTotal: 0 })
  })
})

describe('google-calendar day view: the greeting', () => {
  it('greets by the time of day', () => {
    expect([at(4, 59), at(5), at(11, 59), at(12), at(17, 59), at(18)].map(greeting)).toEqual([
      'Have a wonderful evening',
      'Good morning',
      'Good morning',
      'Good afternoon',
      'Good afternoon',
      'Have a wonderful evening'
    ])
  })
})

describe('google-calendar day view: durations', () => {
  it('reads minutes and hours, rounded to the minute', () => {
    expect([0, 29_000, 45 * MINUTE, HOUR, 90 * MINUTE + 20_000, -MINUTE].map(duration)).toEqual([
      '0 min',
      '0 min',
      '45 min',
      '1 h',
      '1 h 30 min',
      '0 min'
    ])
  })
})

describe('google-calendar day view: where a time sits on the day', () => {
  it('reads the local clock, so DST days place events on their hour', () => {
    const fallBack = Date.UTC(2026, 9, 24, 22, 0) // 2026-10-25 00:00 local, a 25-hour day
    const springForward = Date.UTC(2026, 2, 28, 23, 0) // 2026-03-29 00:00 local, a 23-hour day
    expect(clockHour(Date.UTC(2026, 9, 25, 9, 0), fallBack)).toBe(10) // 10:00 local
    expect(clockHour(Date.UTC(2026, 2, 29, 8, 0), springForward)).toBe(10) // 10:00 local
    expect(clockHour(at(9, 30), DAY)).toBe(9.5)
  })

  it('clips to the day: 0 before it, 24 from the next day on', () => {
    expect(clockHour(at(-2), DAY)).toBe(0)
    expect(clockHour(NEXT_DAY, DAY)).toBe(24)
    expect(clockHour(at(26), DAY)).toBe(24)
  })
})

describe('google-calendar day view: free spots on the hour grid', () => {
  // 60 px an hour from 8:00, as the grid lays out a day.
  const top = (at_: number) => (clockHour(at_, DAY) - 8) * 60

  it('draws an event 1 px below its start and 2 px shorter, never under the least height', () => {
    expect(eventBox(timed('a', at(9), at(10)), top)).toEqual({ top: 61, height: 58 })
    expect(eventBox(timed('b', at(9), at(9, 15)), top)).toEqual({ top: 61, height: MIN_EVENT_PX })
  })

  it('places each free block between the events around it', () => {
    const free = daySummary([timed('a', at(10), at(11))], DAY, DAY).free
    expect(freeSpots(free, [timed('a', at(10), at(11))], top)).toEqual([
      { start: at(9), end: at(10), top: 61, height: 58 },
      { start: at(11), end: at(18), top: 181, height: 418 }
    ])
  })

  it('starts a spot below a short event drawn taller than its time, with a gap', () => {
    const events = [timed('a', at(9), at(10)), timed('b', at(10), at(10, 15)), timed('c', at(10, 45), at(12))]
    const [spot] = freeSpots(daySummary(events, DAY, DAY).free, events, top)
    // The 15-minute event is drawn from 121 px to 143 px, so the spot starts at 145 px, not 136 px.
    expect(spot).toEqual({ start: at(10, 15), end: at(10, 45), top: 121 + MIN_EVENT_PX + 2, height: 165 - 1 - 145 })
  })

  it('ignores events that end after the spot starts', () => {
    const events = [timed('a', at(12), at(12, 10))]
    const [spot] = freeSpots([[at(9), at(12)]], events, top)
    expect(spot).toEqual({ start: at(9), end: at(12), top: 61, height: 178 })
  })

  it('never gives a spot a negative height', () => {
    const events = [timed('a', at(9), at(9, 5))]
    const [spot] = freeSpots([[at(9, 5), at(9, 20)]], events, top)
    expect(spot!.height).toBe(0)
  })
})
