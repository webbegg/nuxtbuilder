<script setup lang="ts">
// Added at /tasks by `ctx.addPage` in module.ts: the open tasks, which the user edits here and
// the assistant through the plugin's actions. Both go through the same main-process store, and
// the `changed` push keeps this list current whichever of them made the change.
const { tasks, loaded, available, add, setDone, remove } = useTasks('open')
const assistant = useAssistantPanel()

const title = ref('')
const input = useTemplateRef<{ inputRef?: HTMLInputElement }>('title')

async function submit(): Promise<void> {
  const text = title.value.trim()
  if (text === '') return
  await add({ title: text })
  title.value = ''
}

// What the assistant sees beside this page (core's `useViewContext`): the open tasks with their ids.
useViewContext().define({
  title: 'Open tasks',
  describe: () =>
    tasks.value.length === 0 ? 'No open tasks.' : ['Open tasks:', ...tasks.value.map(taskLine)].join('\n')
})

// In the ⌘K palette and on ⌘⇧N while this page shows.
useCommands().register({
  id: 'tasks.new',
  label: 'New task',
  icon: 'i-lucide-plus',
  shortcut: 'meta_shift_n',
  run: () => input.value?.inputRef?.focus()
})
</script>

<template>
  <UDashboardPanel id="tasks">
    <template #header>
      <AppNavbar title="Tasks" />
    </template>

    <template #body>
      <div class="flex max-w-2xl flex-col gap-4">
        <form class="flex gap-2" @submit.prevent="submit">
          <UInput
            ref="title"
            v-model="title"
            placeholder="What needs doing?"
            class="flex-1"
            :disabled="!available"
            data-test="task-title"
          />
          <UButton type="submit" label="Add" icon="i-lucide-plus" :disabled="!available || title.trim() === ''" />
          <UButton
            v-if="assistant.available"
            label="Ask the assistant"
            icon="i-lucide-sparkles"
            color="neutral"
            variant="outline"
            @click="assistant.open()"
          />
        </form>

        <p v-if="!available" class="text-muted">
          The task list lives in the desktop app: open it in Electron.
        </p>
        <UEmpty
          v-else-if="loaded && tasks.length === 0"
          icon="i-lucide-list-todo"
          title="No open tasks"
          description="Add one above, or ask the assistant: “Add a task to book the venue”."
        />
        <ul v-else class="flex flex-col divide-y divide-default rounded-md border border-default">
          <li v-for="task in tasks" :key="task.id" class="flex items-start gap-3 p-3" data-test="task">
            <UCheckbox :model-value="task.done" class="mt-0.5" @update:model-value="setDone(task.id, $event === true)" />
            <div class="min-w-0 flex-1">
              <p class="truncate">{{ task.title }}</p>
              <p v-if="task.notes" class="text-sm text-muted">{{ task.notes }}</p>
            </div>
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
