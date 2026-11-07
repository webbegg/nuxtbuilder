// The planner's renderer state, shared by <PlannerDragSource> and <PlannerOverlay>: the placements
// (read from and saved to the main module), the drag under way and the free spots of the day the
// grid shows. A press on a task becomes a drag once it moves a few pixels; releasing it over a spot
// that takes the task drops it there, anywhere else leaves everything as it was. Module state: an
// Electron renderer shows one page at a time.
import { computed, reactive, ref, shallowRef, toRaw } from 'vue'
import {
  PLANNER_CHANNELS,
  parsePlacements,
  place,
  remove,
  spotKey,
  tallies,
  type Origin,
  type Placements,
  type PlannerChannel,
  type PlannerTask,
  type Spot
} from '../planner'

export type Invoke = (channel: PlannerChannel, ...args: unknown[]) => Promise<unknown> | undefined

/** The spot under the pointer while dragging, and where in its height (0 at its top, 1 at its end). */
export interface Hover {
  key: string
  fraction: number
}

const THRESHOLD_PX = 5

export const drag = reactive({
  task: undefined as PlannerTask | undefined,
  origin: undefined as Origin | undefined,
  x: 0,
  y: 0,
  hover: undefined as Hover | undefined
})

/** The free spots of the day the grid shows, published by <PlannerOverlay>. */
export const spots = ref<Spot[]>([])
// Plain objects, not reactive proxies: they are sent to the main process, which clones what it
// receives and cannot clone a proxy. Every change replaces the whole value.
export const placements = shallowRef<Placements>({})
/** Task id → its planned time and the number of spots it is in. */
export const planned = computed(() => tallies(placements.value))

let invoke: Invoke | undefined
let report: ((message: string) => void) | undefined
let loading: Promise<void> | undefined
let changed = false

/** Reads the stored placements, once per page load; `onError` hears of a failed save. */
export function connect(next: Invoke | undefined, onError?: (message: string) => void): Promise<void> {
  invoke ??= next
  report ??= onError
  loading ??= (async () => {
    try {
      const stored = parsePlacements(await invoke?.(PLANNER_CHANNELS.placements))
      // A drop made while they were being read wins.
      if (!changed) placements.value = stored
    } catch {
      // Nothing stored can be read: start empty.
    }
  })()
  return loading
}

async function save(next: Placements): Promise<void> {
  changed = true
  placements.value = next
  try {
    await invoke?.(PLANNER_CHANNELS.save, next)
  } catch (cause) {
    report?.(cause instanceof Error ? cause.message : String(cause))
  }
}

export const unplace = (key: string, taskId: string) => save(remove(placements.value, key, taskId))

/**
 * Shows `next`, placements already saved through `PLANNER_CHANNELS.save` by someone else (such as
 * a day plan applied from Home), without saving them again; a read still under way does not
 * replace them.
 */
export function adopt(next: Placements): void {
  changed = true
  placements.value = parsePlacements(next)
}

const press = {
  at: undefined as { x: number, y: number } | undefined,
  read: undefined as (() => PlannerTask | undefined) | undefined,
  origin: undefined as Origin | undefined
}
let swallowClick = false

/** A press on a task (`read` gives it once the drag starts); from a spot, `origin` says which. */
export function startPress(event: PointerEvent, read: () => PlannerTask | undefined, origin?: Origin): void {
  if (event.button !== 0) return
  press.at = { x: event.clientX, y: event.clientY }
  press.read = read
  press.origin = origin
}

function hitTest(x: number, y: number): Hover | undefined {
  const spot = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-planner-spot]')
  if (!spot?.dataset.plannerSpot) return undefined
  const rect = spot.getBoundingClientRect()
  return { key: spot.dataset.plannerSpot, fraction: rect.height > 0 ? (y - rect.top) / rect.height : 0 }
}

function onPointerMove(event: PointerEvent): void {
  if (!press.at || !press.read) return
  if (!drag.task) {
    if (Math.hypot(event.clientX - press.at.x, event.clientY - press.at.y) < THRESHOLD_PX) return
    const task = press.read()
    if (!task) return end(false)
    drag.task = task
    drag.origin = press.origin
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'grabbing'
  }
  drag.x = event.clientX
  drag.y = event.clientY
  drag.hover = hitTest(event.clientX, event.clientY)
}

function drop(): void {
  const { task, hover, origin } = drag
  const spot = hover && spots.value.find((candidate) => spotKey(candidate) === hover.key)
  if (!task || !hover || !spot) return
  const next = place(placements.value, spot, toRaw(task), hover.fraction, origin && { ...origin })
  if (next !== placements.value) void save(next)
}

function end(commit: boolean): void {
  if (drag.task) {
    if (commit) drop()
    // The click that ends a drag does not open the row it started on.
    swallowClick = true
    setTimeout(() => (swallowClick = false), 0)
  }
  drag.task = undefined
  drag.origin = undefined
  drag.hover = undefined
  press.at = undefined
  press.read = undefined
  press.origin = undefined
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
}

const onPointerUp = () => end(true)
const cancel = () => end(false)
const onKey = (event: KeyboardEvent) => {
  if (event.key === 'Escape') end(false)
}
function onClickCapture(event: MouseEvent): void {
  if (!swallowClick) return
  event.stopPropagation()
  event.preventDefault()
}

let listeners = 0
/** Follows the pointer while a component that starts drags is mounted; returns the cleanup. */
export function listen(): () => void {
  if (listeners++ === 0) {
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', onKey)
    window.addEventListener('click', onClickCapture, true)
  }
  return () => {
    if (--listeners > 0) return
    end(false)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('click', onClickCapture, true)
  }
}
