// The user's tasks: what they are, the channels the pages call, and the store the main module
// keeps them in (the plugin's storage). Free of Nuxt and Electron imports, so the pages and the
// main module share the types and channel names.
import type { DesktopStorage } from '@nuxtbuilder/kit/main'

/** One task of the user's list. */
export interface Task {
  id: string
  title: string
  /** Free text the user added, if any. */
  notes?: string
  done: boolean
  /** When it was added, as an ISO date. */
  createdAt: string
}

/** Which tasks a list shows. */
export type TaskFilter = 'all' | 'open' | 'done'

/** What adding a task takes. */
export interface NewTask {
  title: string
  notes?: string
}

/** The plugin's channels: the pages invoke the first four; the main module pushes `changed`. */
export const TASK_CHANNELS = {
  list: 'plugin:tasks:list',
  add: 'plugin:tasks:add',
  setDone: 'plugin:tasks:set-done',
  remove: 'plugin:tasks:remove',
  /** Pushed with the whole list after every change, from a page or from the assistant. */
  changed: 'plugin:tasks:changed'
} as const

export const MAX_TITLE_LENGTH = 200
export const MAX_NOTES_LENGTH = 2000
export const MAX_TASKS = 500

/** The `storage` key the list is kept under. */
const STORAGE_KEY = 'tasks'

const isTask = (value: unknown): value is Task => {
  const task = value as Partial<Task> | null
  return (
    typeof task === 'object' &&
    task !== null &&
    typeof task.id === 'string' &&
    typeof task.title === 'string' &&
    typeof task.done === 'boolean' &&
    typeof task.createdAt === 'string' &&
    (task.notes === undefined || typeof task.notes === 'string')
  )
}

/** `input` as a new task, trimmed; throws for a missing or long title, or notes that are not text. */
export function checkedNewTask(input: unknown): NewTask {
  const { title, notes } = (input ?? {}) as Record<string, unknown>
  if (typeof title !== 'string' || title.trim() === '' || title.trim().length > MAX_TITLE_LENGTH) {
    throw new Error(`A task needs a title of 1 to ${MAX_TITLE_LENGTH} characters.`)
  }
  if (notes !== undefined && (typeof notes !== 'string' || notes.length > MAX_NOTES_LENGTH)) {
    throw new Error(`A task's notes must be text of at most ${MAX_NOTES_LENGTH} characters.`)
  }
  const trimmedNotes = typeof notes === 'string' ? notes.trim() : ''
  return trimmedNotes === '' ? { title: title.trim() } : { title: title.trim(), notes: trimmedNotes }
}

/** The tasks of `tasks` that `filter` shows. */
export const filterTasks = (tasks: readonly Task[], filter: TaskFilter = 'all'): Task[] =>
  tasks.filter((task) => filter === 'all' || task.done === (filter === 'done'))

export interface TaskStoreOptions {
  newId?: () => string
  now?: () => number
}

/**
 * The user's tasks in `storage`, newest first. Each change reads and writes the whole list, one
 * change at a time: the assistant can run several actions at once, and the pages too.
 */
export function createTaskStore(
  storage: DesktopStorage,
  { newId = () => crypto.randomUUID(), now = Date.now }: TaskStoreOptions = {}
) {
  const read = async (): Promise<Task[]> => {
    const stored = await storage.get(STORAGE_KEY)
    return Array.isArray(stored) ? stored.filter(isTask) : []
  }
  const write = (tasks: Task[]) => storage.set(STORAGE_KEY, tasks)
  // The tail of the changes queued so far. A failed change rejects its own caller only.
  let queue: Promise<unknown> = Promise.resolve()
  const change = <T>(run: () => Promise<T>): Promise<T> => {
    const result = queue.then(run)
    queue = result.catch(() => {})
    return result
  }
  const find = (tasks: Task[], id: string): Task => {
    const task = tasks.find((candidate) => candidate.id === id)
    if (!task) throw new Error(`There is no task ${JSON.stringify(id)}.`)
    return task
  }

  return {
    async list(filter: TaskFilter = 'all'): Promise<Task[]> {
      return filterTasks(await read(), filter)
    },

    add(input: NewTask): Promise<Task> {
      return change(async () => {
        const checked = checkedNewTask(input)
        const tasks = await read()
        if (tasks.length >= MAX_TASKS) throw new Error(`The list keeps at most ${MAX_TASKS} tasks: remove some first.`)
        const task: Task = { id: newId(), ...checked, done: false, createdAt: new Date(now()).toISOString() }
        await write([task, ...tasks])
        return task
      })
    },

    setDone(id: string, done: boolean): Promise<Task> {
      return change(async () => {
        const tasks = await read()
        const task = find(tasks, id)
        task.done = done
        await write(tasks)
        return task
      })
    },

    remove(id: string): Promise<void> {
      return change(async () => {
        const tasks = await read()
        find(tasks, id)
        await write(tasks.filter((task) => task.id !== id))
      })
    }
  }
}

export type TaskStore = ReturnType<typeof createTaskStore>
