// The planner's shared module: its channels, and the rules for placing tasks (Jira tickets, GitHub
// pull requests) on the free spots of a day. A spot is a free block between calendar events. A
// task dropped on it takes the whole spot; more tasks share its time equally, in order. A spot
// holds one task plus one per whole hour (under 1h: 1, 1h: 2, 2h: 3, 3h: 4…), and the same task
// once; a task can be in any number of spots. Pure, so the main module and the components both
// import it.

export const HOUR = 3_600_000

export const PLANNER_CHANNELS = {
  /** The placements of today on, as stored. */
  placements: 'plugin:planner:placements',
  /** Stores the placements (all of them, replacing what was stored). */
  save: 'plugin:planner:save'
} as const

export type PlannerChannel = (typeof PLANNER_CHANNELS)[keyof typeof PLANNER_CHANNELS]

export const TASK_SOURCES = ['jira', 'github'] as const
export type TaskSource = (typeof TASK_SOURCES)[number]

export interface PlannerTask {
  /** Unique across sources, such as `jira:ABC-1` or `github:owner/repo#3`. */
  id: string
  source: TaskSource
  /** What the task is known by: the Jira key, or `repo#number`. */
  label: string
  title: string
}

/** A free block of the day, in epoch milliseconds. */
export interface Spot {
  start: number
  end: number
}

/** A spot's tasks in order, with the spot's bounds when a task was last dropped on it. */
export interface Placement extends Spot {
  tasks: PlannerTask[]
}

/** Spot key → its placement. */
export type Placements = Record<string, Placement>

/** Where a placed task being dragged again comes from. */
export interface Origin {
  key: string
  taskId: string
}

/** Why a spot does not take a task. */
export type Refusal = 'already-here' | 'full'

/**
 * A spot is keyed by its end: today's first spot starts at now, so its start moves while the
 * calendar event that ends it does not.
 */
export const spotKey = (spot: Spot): string => String(spot.end)

export const capacity = (spot: Spot): number => 1 + Math.floor((spot.end - spot.start) / HOUR)

/** A spot's tasks, without the one being dragged out of it. */
export function staying(placements: Placements, key: string, origin?: Origin): PlannerTask[] {
  const tasks = placements[key]?.tasks ?? []
  return origin?.key === key ? tasks.filter((task) => task.id !== origin.taskId) : tasks
}

export function refusal(placements: Placements, spot: Spot, task: PlannerTask, origin?: Origin): Refusal | undefined {
  const tasks = staying(placements, spotKey(spot), origin)
  if (tasks.some((other) => other.id === task.id)) return 'already-here'
  if (tasks.length >= capacity(spot)) return 'full'
  return undefined
}

/** The slot a task dropped at `fraction` of the spot's height (0 to 1) takes among `count` tasks. */
export const slotAt = (fraction: number, count: number): number =>
  Math.max(0, Math.min(count, Math.floor(fraction * (count + 1))))

function put(placements: Placements, key: string, placement: Placement): Placements {
  const rest = { ...placements }
  delete rest[key]
  return placement.tasks.length > 0 ? { ...rest, [key]: placement } : rest
}

/**
 * Drops `task` on `spot` at `fraction` of its height; from `origin` it moves there (or within it).
 * A refused drop returns the placements unchanged, so a moved task stays where it was.
 */
export function place(
  placements: Placements,
  spot: Spot,
  task: PlannerTask,
  fraction: number,
  origin?: Origin
): Placements {
  if (refusal(placements, spot, task, origin)) return placements
  const key = spotKey(spot)
  let next = placements
  const from = origin && origin.key !== key ? placements[origin.key] : undefined
  if (origin && from) next = put(next, origin.key, { ...from, tasks: staying(placements, origin.key, origin) })
  const tasks = [...staying(placements, key, origin)]
  tasks.splice(slotAt(fraction, tasks.length), 0, task)
  return put(next, key, { start: spot.start, end: spot.end, tasks })
}

export function remove(placements: Placements, key: string, taskId: string): Placements {
  const placement = placements[key]
  if (!placement?.tasks.some((task) => task.id === taskId)) return placements
  return put(placements, key, { ...placement, tasks: placement.tasks.filter((task) => task.id !== taskId) })
}

export interface Tally {
  /** The task's share of the spots it is in. */
  ms: number
  spots: number
}

/** Task id → its planned time and the number of spots it is in. */
export function tallies(placements: Placements): Map<string, Tally> {
  const result = new Map<string, Tally>()
  for (const { start, end, tasks } of Object.values(placements)) {
    for (const task of tasks) {
      const tally = result.get(task.id) ?? { ms: 0, spots: 0 }
      result.set(task.id, { ms: tally.ms + (end - start) / tasks.length, spots: tally.spots + 1 })
    }
  }
  return result
}

/** The placements that end after `from`. */
export const since = (placements: Placements, from: number): Placements =>
  Object.fromEntries(Object.entries(placements).filter(([, placement]) => placement.end > from))

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0

/** A task as a row describes it (its `data-task-*` attributes) or as stored; undefined if malformed. */
export function parseTask(value: unknown): PlannerTask | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { id, source, label, title } = value as Record<string, unknown>
  if (!isText(id) || !isText(label) || typeof title !== 'string') return undefined
  if (!TASK_SOURCES.includes(source as TaskSource)) return undefined
  return { id, source: source as TaskSource, label, title }
}

/**
 * Placements read back from storage or received from a renderer: malformed spots and tasks are
 * dropped, each spot keyed by its end, with each task once and no more tasks than it holds.
 */
export function parsePlacements(value: unknown): Placements {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {}
  let placements: Placements = {}
  for (const entry of Object.values(value)) {
    if (typeof entry !== 'object' || entry === null) continue
    const { start, end, tasks } = entry as Record<string, unknown>
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) continue
    if (start >= end || !Array.isArray(tasks)) continue
    const spot = { start, end }
    const kept: PlannerTask[] = []
    for (const task of tasks.map(parseTask)) {
      if (task && !kept.some((other) => other.id === task.id) && kept.length < capacity(spot)) kept.push(task)
    }
    placements = put(placements, spotKey(spot), { ...spot, tasks: kept })
  }
  return placements
}

/** A duration as "45m", "2h" or "1h 40m", rounded to the minute. */
export function durationLabel(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return hours === 0 ? `${rest}m` : rest === 0 ? `${hours}h` : `${hours}h ${rest}m`
}
