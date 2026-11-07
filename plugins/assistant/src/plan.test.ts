import { describe, expect, it } from 'vitest'
import { applyPlan, validatePlan, type PlanTask, type Placements, type Spot } from './plan'

const HOUR = 3_600_000
const day = new Date(2026, 10, 7).getTime()

const short: Spot = { start: day + 10 * HOUR + 15 * 60_000, end: day + 11 * HOUR } // 45m: room for 1
const long: Spot = { start: day + 12 * HOUR, end: day + 15 * HOUR } // 3h: room for 4
const key = (spot: Spot) => String(spot.end)

const task = (id: string): PlanTask => ({ id: `jira:${id}`, source: 'jira', label: id, title: `Work on ${id}` })
const [one, two, three, four, five] = ['ABC-1', 'ABC-2', 'ABC-3', 'ABC-4', 'ABC-5'].map(task) as [
  PlanTask, PlanTask, PlanTask, PlanTask, PlanTask
]
const tasks = [one, two, three, four, five]
const spots = [short, long]

const entry = (task: PlanTask, spot: Spot, why = 'because') => ({ taskId: task.id, spot: key(spot), why })

describe('validatePlan', () => {
  it('accepts tasks that fit in the spots of the day, in the plan\'s order', () => {
    const { accepted, dropped } = validatePlan([entry(one, short), entry(two, long)], { spots, tasks, placements: {} })
    expect(dropped).toEqual([])
    expect(accepted).toEqual([
      { task: one, spot: short, why: 'because' },
      { task: two, spot: long, why: 'because' }
    ])
  })

  it('drops an unknown task and an unknown spot, with the reason', () => {
    const { accepted, dropped } = validatePlan(
      [{ taskId: 'jira:NOPE-1', spot: key(short), why: '' }, { taskId: one.id, spot: '12345', why: '' }, entry(two, long)],
      { spots, tasks, placements: {} }
    )
    expect(accepted.map(({ task }) => task.id)).toEqual([two.id])
    expect(dropped).toEqual([
      { taskId: 'jira:NOPE-1', reason: 'unknown-task' },
      { taskId: one.id, reason: 'unknown-spot' }
    ])
  })

  it('drops a task already in the spot, placed before or earlier in the same plan', () => {
    const placements: Placements = { [key(long)]: { ...long, tasks: [one] } }
    const { accepted, dropped } = validatePlan([entry(one, long), entry(two, long), entry(two, long)], { spots, tasks, placements })
    expect(accepted.map(({ task }) => task.id)).toEqual([two.id])
    expect(dropped).toEqual([
      { taskId: one.id, reason: 'already-here' },
      { taskId: two.id, reason: 'already-here' }
    ])
  })

  it('lets a task into several spots', () => {
    const { accepted } = validatePlan([entry(one, short), entry(one, long)], { spots, tasks, placements: {} })
    expect(accepted).toHaveLength(2)
  })

  it('drops what a spot cannot hold: one task, plus one per whole hour, counting the ones already there', () => {
    const { accepted, dropped } = validatePlan([entry(one, short), entry(two, short)], { spots, tasks, placements: {} })
    expect(accepted.map(({ task }) => task.id)).toEqual([one.id])
    expect(dropped).toEqual([{ taskId: two.id, reason: 'full' }])

    const placements: Placements = { [key(long)]: { ...long, tasks: [one, two, three] } }
    const second = validatePlan([entry(four, long), entry(five, long)], { spots, tasks, placements })
    expect(second.accepted.map(({ task }) => task.id)).toEqual([four.id])
    expect(second.dropped).toEqual([{ taskId: five.id, reason: 'full' }])
  })

  it('answers nothing for an empty plan', () => {
    expect(validatePlan([], { spots, tasks, placements: {} })).toEqual({ accepted: [], dropped: [] })
  })
})

describe('applyPlan', () => {
  it('places the tasks in their spots, after the ones already there', () => {
    const placements: Placements = { [key(long)]: { ...long, tasks: [one] } }
    const { accepted } = validatePlan([entry(two, long), entry(three, short)], { spots, tasks, placements })
    expect(applyPlan(placements, accepted)).toEqual({
      [key(long)]: { ...long, tasks: [one, two] },
      [key(short)]: { ...short, tasks: [three] }
    })
  })

  it('keeps every existing placement, and never removes a task', () => {
    const elsewhere: Spot = { start: day + 16 * HOUR, end: day + 17 * HOUR }
    const placements: Placements = { [key(elsewhere)]: { ...elsewhere, tasks: [four, five] } }
    const { accepted } = validatePlan([entry(one, short)], { spots, tasks, placements })
    const merged = applyPlan(placements, accepted)
    expect(merged[key(elsewhere)]).toBe(placements[key(elsewhere)])
    expect(Object.keys(merged).sort()).toEqual([key(elsewhere), key(short)].sort())
  })

  it('does not change the placements it is given', () => {
    const placements: Placements = {}
    applyPlan(placements, [{ task: one, spot: short }])
    expect(placements).toEqual({})
  })

  it('skips a placement the planner would refuse, and applies the same plan only once', () => {
    const accepted = [{ task: one, spot: short }, { task: two, spot: short }]
    const merged = applyPlan({}, accepted)
    expect(merged).toEqual({ [key(short)]: { ...short, tasks: [one] } })
    expect(applyPlan(merged, accepted)).toEqual(merged)
  })

  it('moves a spot\'s bounds to the ones now, as the planner does', () => {
    const placements: Placements = { [key(long)]: { ...long, tasks: [one] } }
    const now: Spot = { start: day + 13 * HOUR, end: long.end }
    expect(applyPlan(placements, [{ task: two, spot: now }])).toEqual({ [key(long)]: { ...now, tasks: [one, two] } })
  })
})
