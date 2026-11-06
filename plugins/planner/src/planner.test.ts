import { describe, expect, it } from 'vitest'
import {
  HOUR,
  PLANNER_CHANNELS,
  capacity,
  durationLabel,
  parsePlacements,
  parseTask,
  place,
  refusal,
  remove,
  since,
  slotAt,
  spotKey,
  staying,
  tallies,
  type Placements,
  type PlannerTask,
  type Spot
} from './planner'

const DAY = Date.UTC(2026, 10, 6)
const MINUTE = 60_000
const at = (hour: number, minute = 0) => DAY + hour * HOUR + minute * MINUTE
const spot = (from: number, to: number): Spot => ({ start: at(from), end: at(to) })

const task = (label: string, source: PlannerTask['source'] = 'jira'): PlannerTask => ({
  id: `${source}:${label}`,
  source,
  label,
  title: `Title of ${label}`
})
const A = task('ABC-1')
const B = task('ABC-2')
const C = task('web#3', 'github')
const D = task('web#4', 'github')

const ids = (placements: Placements, s: Spot) => placements[spotKey(s)]?.tasks.map((t) => t.id)

describe('planner channels', () => {
  it('are namespaced under the plugin id', () => {
    for (const channel of Object.values(PLANNER_CHANNELS)) expect(channel).toMatch(/^plugin:planner:[a-z][a-zA-Z0-9-]*$/)
  })
})

describe('capacity', () => {
  it('holds one task, plus one per whole hour of the spot', () => {
    expect(capacity({ start: at(9), end: at(9, 30) })).toBe(1)
    expect(capacity({ start: at(9), end: at(9, 59) })).toBe(1)
    expect(capacity(spot(9, 10))).toBe(2)
    expect(capacity({ start: at(9), end: at(10, 45) })).toBe(2)
    expect(capacity(spot(9, 11))).toBe(3)
    expect(capacity(spot(9, 12))).toBe(4)
  })
})

describe('slotAt', () => {
  it('is the slot under the pointer among the tasks already there', () => {
    expect(slotAt(0.3, 0)).toBe(0)
    expect(slotAt(0.2, 1)).toBe(0)
    expect(slotAt(0.7, 1)).toBe(1)
    expect(slotAt(0.5, 2)).toBe(1)
    expect(slotAt(0.9, 2)).toBe(2)
  })

  it('stays within the spot at its edges', () => {
    expect(slotAt(-0.2, 2)).toBe(0)
    expect(slotAt(1, 2)).toBe(2)
    expect(slotAt(1.5, 2)).toBe(2)
  })
})

describe('place', () => {
  it('fills a free spot with the task', () => {
    const s = spot(9, 10)
    expect(place({}, s, A, 0.5)).toEqual({ [spotKey(s)]: { start: s.start, end: s.end, tasks: [A] } })
  })

  it('keys a spot by its end, so a placement follows today\'s spot while its start moves with now', () => {
    const before = place({}, spot(9, 11), A, 0.5)
    const later = place(before, { start: at(9, 40), end: at(11) }, B, 0.9)
    expect(ids(later, spot(9, 11))).toEqual([A.id, B.id])
  })

  it('puts the task in the slot under the pointer', () => {
    const s = spot(9, 12)
    let placements = place({}, s, A, 0.5)
    placements = place(placements, s, B, 0.1)
    expect(ids(placements, s)).toEqual([B.id, A.id])
    placements = place(placements, s, C, 0.5)
    expect(ids(placements, s)).toEqual([B.id, C.id, A.id])
  })

  it('leaves the task free to go into other spots too', () => {
    const morning = spot(9, 10)
    const afternoon = spot(15, 16)
    const placements = place(place({}, morning, A, 0.5), afternoon, A, 0.5)
    expect(ids(placements, morning)).toEqual([A.id])
    expect(ids(placements, afternoon)).toEqual([A.id])
  })

  it('refuses a task already in the spot', () => {
    const s = spot(9, 12)
    const placements = place({}, s, A, 0.5)
    expect(refusal(placements, s, A)).toBe('already-here')
    expect(place(placements, s, A, 0.9)).toBe(placements)
  })

  it('refuses a task once the spot is full', () => {
    const s = spot(9, 10)
    const placements = place(place({}, s, A, 0.5), s, B, 0.9)
    expect(refusal(placements, s, C)).toBe('full')
    expect(place(placements, s, C, 0.5)).toBe(placements)
    expect(refusal(placements, spot(9, 11), C)).toBeUndefined()
  })

  it('says a task is already here before saying the spot is full', () => {
    const s = { start: at(9), end: at(9, 45) }
    expect(refusal(place({}, s, A, 0.5), s, A)).toBe('already-here')
  })

  it('reorders a placed task within its spot', () => {
    const s = spot(9, 12)
    let placements = [A, B, C].reduce((acc, t) => place(acc, s, t, 1), {} as Placements)
    expect(ids(placements, s)).toEqual([A.id, B.id, C.id])
    const origin = { key: spotKey(s), taskId: A.id }
    expect(staying(placements, spotKey(s), origin).map((t) => t.id)).toEqual([B.id, C.id])
    placements = place(placements, s, A, 0.9, origin)
    expect(ids(placements, s)).toEqual([B.id, C.id, A.id])
  })

  it('lets a placed task back into its own full spot', () => {
    const s = spot(9, 10)
    const placements = place(place({}, s, A, 0.5), s, B, 0.9)
    const origin = { key: spotKey(s), taskId: B.id }
    expect(refusal(placements, s, B, origin)).toBeUndefined()
    expect(ids(place(placements, s, B, 0, origin), s)).toEqual([B.id, A.id])
  })

  it('moves a placed task to another spot, and forgets a spot left empty', () => {
    const from = spot(9, 10)
    const to = spot(15, 17)
    let placements = place(place({}, from, A, 0.5), to, B, 0.5)
    placements = place(placements, to, A, 0.9, { key: spotKey(from), taskId: A.id })
    expect(ids(placements, to)).toEqual([B.id, A.id])
    expect(placements[spotKey(from)]).toBeUndefined()
  })

  it('keeps a moved task in its spot when the target refuses it', () => {
    const from = spot(9, 10)
    const to = { start: at(15), end: at(15, 30) }
    const placements = place(place({}, from, A, 0.5), to, B, 0.5)
    expect(place(placements, to, A, 0.5, { key: spotKey(from), taskId: A.id })).toBe(placements)
  })

  it('does not change the placements it was given', () => {
    const s = spot(9, 11)
    const placements = place({}, s, A, 0.5)
    const copy = structuredClone(placements)
    place(placements, s, B, 0.9)
    remove(placements, spotKey(s), A.id)
    expect(placements).toEqual(copy)
  })
})

describe('remove', () => {
  it('takes the task out of the spot only', () => {
    const s = spot(9, 11)
    const other = spot(15, 16)
    const placements = place(place(place({}, s, A, 0.5), s, B, 0.9), other, A, 0.5)
    const next = remove(placements, spotKey(s), A.id)
    expect(ids(next, s)).toEqual([B.id])
    expect(ids(next, other)).toEqual([A.id])
  })

  it('forgets a spot left empty, and ignores what is not there', () => {
    const s = spot(9, 11)
    const placements = place({}, s, A, 0.5)
    expect(remove(placements, spotKey(s), A.id)).toEqual({})
    expect(remove(placements, spotKey(s), B.id)).toBe(placements)
    expect(remove(placements, 'missing', A.id)).toBe(placements)
  })
})

describe('tallies', () => {
  it('adds up each task\'s share of every spot it is in', () => {
    const morning = spot(9, 11)
    const afternoon = { start: at(15), end: at(15, 40) }
    const placements = place(place(place({}, morning, A, 0.5), morning, B, 0.9), afternoon, A, 0.5)
    const result = tallies(placements)
    expect(result.get(A.id)).toEqual({ ms: HOUR + 40 * MINUTE, spots: 2 })
    expect(result.get(B.id)).toEqual({ ms: HOUR, spots: 1 })
    expect(result.get(C.id)).toBeUndefined()
  })
})

describe('since', () => {
  it('drops the placements that ended by then', () => {
    const placements = place(place({}, spot(9, 10), A, 0.5), spot(15, 16), B, 0.5)
    expect(Object.keys(since(placements, at(10)))).toEqual([spotKey(spot(15, 16))])
    expect(since(placements, at(9))).toEqual(placements)
  })
})

describe('parsePlacements', () => {
  const s = spot(9, 11)

  it('reads back what was stored', () => {
    const placements = place(place({}, s, A, 0.5), spot(15, 16), C, 0.5)
    expect(parsePlacements(JSON.parse(JSON.stringify(placements)))).toEqual(placements)
  })

  it('is empty for anything but an object', () => {
    for (const value of [undefined, null, 'x', 3, [], [{}]]) expect(parsePlacements(value)).toEqual({})
  })

  it('drops malformed spots and tasks, and spots left without tasks', () => {
    const parsed = parsePlacements({
      a: { start: 'x', end: at(10), tasks: [A] },
      b: { start: at(12), end: at(11), tasks: [A] },
      c: { start: at(13), end: at(14), tasks: 'nope' },
      d: { start: at(15), end: at(16), tasks: [{ ...B, source: 'trello' }, { ...B, title: 3 }, { id: '' }, null] },
      e: { start: s.start, end: s.end, tasks: [A, { ...C, extra: true }] }
    })
    expect(parsed).toEqual({ [spotKey(s)]: { start: s.start, end: s.end, tasks: [A, C] } })
  })

  it('keys each spot by its end, keeps a task once and no more tasks than the spot holds', () => {
    const half = { start: at(9), end: at(9, 30) }
    expect(parsePlacements({
      wrong: { start: s.start, end: s.end, tasks: [A, A, B, C, D] },
      other: { start: half.start, end: half.end, tasks: [B, C] }
    })).toEqual({
      [spotKey(s)]: { start: s.start, end: s.end, tasks: [A, B, C] },
      [spotKey(half)]: { start: half.start, end: half.end, tasks: [B] }
    })
  })
})

describe('parseTask', () => {
  it('reads a task as a row describes it', () => {
    expect(parseTask({ id: 'jira:ABC-1', source: 'jira', label: 'ABC-1', title: 'Fix it' }))
      .toEqual({ id: 'jira:ABC-1', source: 'jira', label: 'ABC-1', title: 'Fix it' })
  })

  it('needs an id, a known source and a label', () => {
    expect(parseTask({ source: 'jira', label: 'ABC-1', title: '' })).toBeUndefined()
    expect(parseTask({ id: 'x', source: 'trello', label: 'ABC-1', title: '' })).toBeUndefined()
    expect(parseTask({ id: 'x', source: 'github', title: '' })).toBeUndefined()
    expect(parseTask({ id: 'x', source: 'github', label: 'web#1' })).toBeUndefined()
    expect(parseTask(undefined)).toBeUndefined()
  })
})

describe('durationLabel', () => {
  it('reads as hours and minutes, rounded to the minute', () => {
    expect(durationLabel(45 * MINUTE)).toBe('45m')
    expect(durationLabel(2 * HOUR)).toBe('2h')
    expect(durationLabel(HOUR + 40 * MINUTE + 20_000)).toBe('1h 40m')
    expect(durationLabel(0)).toBe('0m')
  })
})
