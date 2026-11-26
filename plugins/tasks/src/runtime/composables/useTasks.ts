// Auto-imported (see `addImportsDir` in module.ts): the task list of a page, loaded through the
// plugin's channels and kept up to date by its `changed` push, so a change the assistant makes
// shows at once.
import { TASK_CHANNELS, type NewTask, type Task, type TaskFilter } from '../../tasks'

export function useTasks(filter: TaskFilter) {
  const desktop = useDesktop()
  const all = ref<Task[]>([])
  const loaded = ref(false)
  const tasks = computed(() => all.value.filter(task => filter === 'all' || task.done === (filter === 'done')))

  // Pushed data crosses a process boundary: keep only what looks like a task list.
  const isTaskList = (data: unknown): data is Task[] =>
    Array.isArray(data) && data.every(task => typeof (task as Task | null)?.id === 'string')

  let stop: (() => void) | undefined
  onMounted(async () => {
    if (!desktop) {
      loaded.value = true
      return
    }
    stop = desktop.onPush(TASK_CHANNELS.changed, (data) => {
      if (isTaskList(data)) all.value = data
    })
    all.value = (await desktop.invoke(TASK_CHANNELS.list, 'all')) as Task[]
    loaded.value = true
  })
  onUnmounted(() => stop?.())

  return {
    tasks,
    loaded,
    available: desktop !== undefined,
    add: (task: NewTask) => desktop?.invoke(TASK_CHANNELS.add, task),
    setDone: (id: string, done: boolean) => desktop?.invoke(TASK_CHANNELS.setDone, { id, done }),
    remove: (id: string) => desktop?.invoke(TASK_CHANNELS.remove, id)
  }
}

/** A task as the assistant's view context reads it: one line with its id, state and title. */
export const taskLine = (task: Task): string =>
  `- [${task.done ? 'x' : ' '}] ${task.title} (id ${task.id})${task.notes ? `: ${task.notes}` : ''}`
