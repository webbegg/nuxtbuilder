<script setup lang="ts">
// <PlannerDragSource>: makes the task rows inside it draggable onto the free spots of
// <PlannerOverlay>. A row is a task when it carries `data-task-id`, `data-task-source` (`jira` or
// `github`), `data-task-label` and `data-task-title`, as the jira and github plugins' rows do. A
// card follows the pointer, with the task's planned time so far. The task stays in its list.
import { durationLabel, parseTask } from '../../planner'
import { connect, drag, listen, planned, startPress } from '../state'
import type { PlannerChannel } from '../../planner'

const desktop = useDesktop()
const toast = useToast()

function readTask(row: HTMLElement) {
  const { taskId, taskSource, taskLabel, taskTitle } = row.dataset
  return parseTask({ id: taskId, source: taskSource, label: taskLabel, title: taskTitle })
}

function onPointerDown(event: PointerEvent): void {
  const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-task-id]') : null
  if (row) startPress(event, () => readTask(row))
}

const tally = computed(() => (drag.task ? planned.value.get(drag.task.id) : undefined))

let stop: (() => void) | undefined
onMounted(() => {
  stop = listen()
  void connect(
    (channel: PlannerChannel, ...args: unknown[]) => desktop?.invoke(channel, ...args),
    (message) => toast.add({ title: 'Could not save the plan', description: message, color: 'error' })
  )
})
onBeforeUnmount(() => stop?.())
</script>

<template>
  <div
    class="[&_[data-task-id]]:cursor-grab"
    data-test="planner-drag-source"
    @pointerdown="onPointerDown"
    @dragstart.prevent
  >
    <slot />

    <Teleport to="body">
      <div
        v-if="drag.task"
        class="pointer-events-none fixed z-[100] w-64 -translate-x-4 -translate-y-1/2 rounded-md border-l-4 bg-default px-3 py-2 text-xs shadow-xl ring-1 ring-default"
        :class="drag.task.source === 'jira' ? 'border-sky-500' : 'border-violet-500'"
        :style="{ left: `${drag.x}px`, top: `${drag.y}px` }"
        data-test="planner-drag-card"
      >
        <p class="font-mono text-muted">
          {{ drag.task.label }}
        </p>
        <p class="truncate font-medium">
          {{ drag.task.title }}
        </p>
        <p class="mt-1 text-muted">
          <template v-if="tally">
            Planned {{ durationLabel(tally.ms) }} in {{ tally.spots }} {{ tally.spots === 1 ? 'spot' : 'spots' }}
          </template>
          <template v-else>
            Not planned yet
          </template>
        </p>
      </div>
    </Teleport>
  </div>
</template>
