<script setup lang="ts">
// Added at /tasks/done: the tasks marked done, a second page the assistant can open
// (ai-chat's `open-page` action) and describe.
const { tasks, loaded, available, setDone, remove } = useTasks('done')

useViewContext().define({
  title: 'Done tasks',
  describe: () =>
    tasks.value.length === 0 ? 'No done tasks.' : ['Done tasks:', ...tasks.value.map(taskLine)].join('\n')
})
</script>

<template>
  <UDashboardPanel id="tasks-done">
    <template #header>
      <AppNavbar title="Done" />
    </template>

    <template #body>
      <div class="flex max-w-2xl flex-col gap-4">
        <p v-if="!available" class="text-muted">
          The task list lives in the desktop app: open it in Electron.
        </p>
        <UEmpty
          v-else-if="loaded && tasks.length === 0"
          icon="i-lucide-circle-check-big"
          title="Nothing done yet"
          description="Tasks you or the assistant mark done show here."
        />
        <ul v-else class="flex flex-col divide-y divide-default rounded-md border border-default">
          <li v-for="task in tasks" :key="task.id" class="flex items-start gap-3 p-3" data-test="task">
            <UCheckbox :model-value="task.done" class="mt-0.5" @update:model-value="setDone(task.id, $event === true)" />
            <p class="min-w-0 flex-1 truncate text-muted line-through">{{ task.title }}</p>
            <UButton
              icon="i-lucide-trash-2"
              color="neutral"
              variant="ghost"
              size="sm"
              aria-label="Remove"
              @click="remove(task.id)"
            />
          </li>
        </ul>
      </div>
    </template>
  </UDashboardPanel>
</template>
