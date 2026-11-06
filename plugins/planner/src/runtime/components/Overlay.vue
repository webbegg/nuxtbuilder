<script setup lang="ts">
// <PlannerOverlay>: drawn over an hour grid, in its coordinates (such as in the google-calendar
// agenda's `grid-overlay` slot, which gives the day's free `spots`). It shows the tasks placed on the
// day's free spots, stacked in equal shares of the spot's time. While a task is dragged, meetings
// fade, the spots that take it light up, each spot shows its free time or why it does not take the
// task, and the hovered spot previews the drop. Placed tasks drag again, within their spot to
// reorder or onto another spot to move; × removes one.
import { capacity, durationLabel, refusal, slotAt, spotKey, staying, type PlannerChannel, type PlannerTask } from '../../planner'
import { connect, drag, listen, placements, spots, startPress, unplace } from '../state'

/** A free block of the day and where it sits on the grid, in pixels. */
interface GridSpot {
  start: number
  end: number
  top: number
  height: number
}

const props = defineProps<{ spots: GridSpot[] }>()

const desktop = useDesktop()
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

watchEffect(() => {
  spots.value = props.spots.map(({ start, end }) => ({ start, end }))
})

const refused = (spot: GridSpot) => (drag.task ? refusal(placements.value, spot, drag.task, drag.origin) : undefined)
const lit = (spot: GridSpot) => !!drag.task && !refused(spot)
const hovered = (spot: GridSpot) => drag.hover?.key === spotKey(spot)

interface Item {
  task: PlannerTask
  /** The dragged task, previewed where it would land. */
  preview: boolean
  start: number
  end: number
}

// A spot's tasks, with the dragged one where it would land, each with its share of the spot's time.
const items = computed(() => {
  const result = new Map<string, Item[]>()
  for (const spot of props.spots) {
    const key = spotKey(spot)
    const tasks = staying(placements.value, key, drag.origin).map((task) => ({ task, preview: false }))
    if (drag.task && drag.hover?.key === key && !refusal(placements.value, spot, drag.task, drag.origin)) {
      tasks.splice(slotAt(drag.hover.fraction, tasks.length), 0, { task: drag.task, preview: true })
    }
    const share = (spot.end - spot.start) / Math.max(1, tasks.length)
    result.set(key, tasks.map((item, index) => ({ ...item, start: spot.start + index * share, end: spot.start + (index + 1) * share })))
  }
  return result
})

const refusalLabel = (spot: GridSpot) => (refused(spot) === 'already-here' ? 'already here' : `full · ${capacity(spot)} max`)

const sourceClass = (task: PlannerTask) =>
  task.source === 'jira' ? 'border-sky-500 bg-sky-500/15' : 'border-violet-500 bg-violet-500/15'

function itemStyle(index: number, count: number) {
  return { top: `calc(${(index / count) * 100}% + 1px)`, height: `calc(${100 / count}% - 2px)` }
}

let stop: (() => void) | undefined
onMounted(() => {
  stop = listen()
  void connect((channel: PlannerChannel, ...args: unknown[]) => desktop?.invoke(channel, ...args))
})
onBeforeUnmount(() => {
  stop?.()
  spots.value = []
})
</script>

<template>
  <div
    class="pointer-events-none absolute inset-0 z-[5]"
    data-test="planner-overlay"
  >
    <div
      v-if="drag.task"
      class="absolute inset-0 bg-default/70 backdrop-blur-[1px]"
    />

    <div
      v-for="spot in props.spots"
      :key="spotKey(spot)"
      class="absolute inset-x-0 rounded-md transition-colors"
      :class="[
        drag.task ? 'pointer-events-auto' : '',
        lit(spot)
          ? hovered(spot) ? 'bg-primary/25 outline-2 outline-primary' : 'bg-primary/10 outline-2 outline-dashed outline-primary/60'
          : drag.task ? 'bg-elevated/60 outline-1 outline-default' : ''
      ]"
      :style="{ top: `${spot.top}px`, height: `${spot.height}px` }"
      :data-planner-spot="spotKey(spot)"
      :data-refused="refused(spot)"
      data-test="planner-spot"
    >
      <span
        v-if="drag.task && !items.get(spotKey(spot))?.length"
        class="absolute inset-0 flex items-center justify-center text-xs font-medium"
        :class="lit(spot) ? 'text-primary' : 'text-muted'"
      >
        {{ durationLabel(spot.end - spot.start) }} free
      </span>
      <span
        v-else-if="drag.task && !lit(spot)"
        class="absolute top-1 right-2 z-10 rounded bg-default px-1.5 text-[10px] text-muted ring-1 ring-default"
      >
        {{ refusalLabel(spot) }}
      </span>

      <div
        v-for="(item, index) in items.get(spotKey(spot))"
        :key="`${item.task.id}-${item.preview}`"
        class="group absolute inset-x-0.5 overflow-hidden rounded-md border-l-4 px-2 py-1 text-xs"
        :class="[sourceClass(item.task), item.preview ? 'border-dashed opacity-60' : 'pointer-events-auto cursor-grab']"
        :style="itemStyle(index, items.get(spotKey(spot))!.length)"
        :data-task="item.task.id"
        data-test="planner-placed-task"
        @pointerdown="!item.preview && startPress($event, () => item.task, { key: spotKey(spot), taskId: item.task.id })"
      >
        <div class="flex items-start gap-1">
          <div class="min-w-0 flex-1">
            <p class="truncate font-medium">
              <span class="font-mono text-muted">{{ item.task.label }}</span> {{ item.task.title }}
            </p>
            <p class="truncate text-muted tabular-nums">
              {{ time.format(item.start) }} – {{ time.format(item.end) }} · {{ durationLabel(item.end - item.start) }}
            </p>
          </div>
          <UButton
            v-if="!item.preview && !drag.task"
            icon="i-lucide-x"
            size="xs"
            variant="ghost"
            color="neutral"
            class="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            aria-label="Remove from the plan"
            data-test="planner-remove"
            @pointerdown.stop
            @click="unplace(spotKey(spot), item.task.id)"
          />
        </div>
      </div>
    </div>
  </div>
</template>
