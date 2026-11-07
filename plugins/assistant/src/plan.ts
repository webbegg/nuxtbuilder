// The day plan Claude proposes, checked against the day's real free spots with the planner's own
// rules (`refusal`, `place`) before anything is placed. Pure and free of Nuxt, Electron and Node
// imports. Placements built here are the ones the planner's `save` stores.
import {
  place,
  refusal,
  spotKey,
  type Placement,
  type Placements,
  type PlannerTask,
  type Spot
} from '@nuxtbuilder/plugin-planner/planner'

export { spotKey, type Placement, type Placements, type Spot }

/** A task the plan may place: the planner's task. */
export type PlanTask = PlannerTask

/** One placement of the plan, as the briefing carries it: the task's id and the spot's key. */
export interface ProposedPlacement {
  taskId: string
  spot: string
  why?: string
}

export type DropReason = 'unknown-task' | 'unknown-spot' | 'already-here' | 'full'

export interface AcceptedPlacement {
  task: PlanTask
  spot: Spot
  why?: string
}

export interface DroppedPlacement {
  taskId: string
  reason: DropReason
}

export interface PlanChecks {
  /** The free spots of the day the plan may use. */
  spots: readonly Spot[]
  /** The tasks the plan may place. */
  tasks: readonly PlanTask[]
  /** What the planner holds now. */
  placements: Placements
}

/**
 * The placements with `task` after the ones in `spot` (dropped at the bottom); unchanged when the
 * planner would refuse it.
 */
const append = (placements: Placements, spot: Spot, task: PlanTask): Placements =>
  place(placements, spot, task, 1)

/**
 * Splits the plan into the placements that fit and the ones that do not, each checked after the
 * ones accepted before it, so the plan as a whole respects every spot's capacity.
 */
export function validatePlan(
  plan: readonly ProposedPlacement[],
  { spots, tasks, placements }: PlanChecks
): { accepted: AcceptedPlacement[]; dropped: DroppedPlacement[] } {
  const accepted: AcceptedPlacement[] = []
  const dropped: DroppedPlacement[] = []
  let current = placements
  for (const { taskId, spot: key, why } of plan) {
    const task = tasks.find((candidate) => candidate.id === taskId)
    const spot = spots.find((candidate) => spotKey(candidate) === key)
    if (!task || !spot) {
      dropped.push({ taskId, reason: task ? 'unknown-spot' : 'unknown-task' })
      continue
    }
    const reason = refusal(current, spot, task)
    if (reason) {
      dropped.push({ taskId, reason })
      continue
    }
    current = append(current, spot, task)
    accepted.push({ task, spot, ...(why !== undefined ? { why } : {}) })
  }
  return { accepted, dropped }
}

/**
 * The placements with the accepted ones added after what each spot holds. Everything already
 * placed stays; nothing is ever removed. Give the result to the planner's `save`, which replaces
 * all the placements.
 */
export function applyPlan(placements: Placements, accepted: readonly Pick<AcceptedPlacement, 'task' | 'spot'>[]): Placements {
  return accepted.reduce((merged, { task, spot }) => append(merged, spot, task), placements)
}
