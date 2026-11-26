import { z } from 'zod'
import { defineAction, defineDesktopMain, errorMessage } from '@nuxtbuilder/kit/main'
import { createTaskStore, MAX_NOTES_LENGTH, MAX_TITLE_LENGTH, TASK_CHANNELS, type TaskFilter } from './tasks'

const FILTERS: readonly TaskFilter[] = ['all', 'open', 'done']

/** The error a channel throws for an argument from the page it cannot take. */
const refusal = (action: string, reason: string) => new Error(`Plugin "tasks" cannot ${action}: ${reason}`)

// The user's tasks, in the plugin's storage. The pages reach them through the channels, and the
// assistant through the actions (ADR 0009): both call the same store, and every change pushes the
// whole list to the open task pages, so a page shows what the assistant did at once.
export default defineDesktopMain(({ handle, push, storage, addAction }) => {
  const store = createTaskStore(storage)
  // The change is saved by now: a push that fails (no window, say) must not report it as failed,
  // or the assistant may run it again.
  const changed = async <T>(result: T): Promise<T> => {
    try {
      push(TASK_CHANNELS.changed, await store.list())
    } catch (error) {
      console.warn(`[tasks] could not push the list: ${errorMessage(error)}`)
    }
    return result
  }

  handle(TASK_CHANNELS.list, (_event, filter = 'all') => {
    if (!FILTERS.includes(filter as TaskFilter)) throw refusal('list the tasks', 'the filter is invalid.')
    return store.list(filter as TaskFilter)
  })

  handle(TASK_CHANNELS.add, async (_event, input) => {
    const task = await store.add(input as never).catch((error: unknown) => {
      throw refusal('add the task', errorMessage(error))
    })
    return changed(task)
  })

  handle(TASK_CHANNELS.setDone, async (_event, request) => {
    const { id, done } = (request ?? {}) as Record<string, unknown>
    if (typeof id !== 'string' || typeof done !== 'boolean') throw refusal('change the task', 'expected { id, done }.')
    return changed(await store.setDone(id, done))
  })

  handle(TASK_CHANNELS.remove, async (_event, id) => {
    if (typeof id !== 'string') throw refusal('remove the task', 'the id is invalid.')
    return changed(await store.remove(id))
  })

  addAction(
    defineAction({
      name: 'list',
      title: 'List the tasks',
      description:
        'The user\'s tasks, newest first: id, title, notes, done and createdAt. Use the ids it gives with the other task actions.',
      input: z.object({
        filter: z.enum(['all', 'open', 'done']).optional().describe('Which tasks: open ones (the default), done ones, or all.')
      }),
      readOnly: true,
      run: ({ filter }) => store.list(filter ?? 'open')
    })
  )

  addAction(
    defineAction({
      name: 'add',
      title: 'Add a task',
      description: 'Adds an open task to the top of the user\'s list and returns it.',
      input: z.object({
        title: z.string().min(1).max(MAX_TITLE_LENGTH).describe('What to do, short, such as "Book the venue".'),
        notes: z.string().max(MAX_NOTES_LENGTH).optional().describe('Details, if the user gave any.')
      }),
      run: async (input) => changed(await store.add(input))
    })
  )

  addAction(
    defineAction({
      name: 'complete',
      title: 'Mark a task done',
      description: 'Marks a task done, or open again with done: false, and returns it.',
      input: z.object({
        id: z.string().describe('The task\'s id, from the list action.'),
        done: z.boolean().optional().describe('false reopens the task; true (the default) marks it done.')
      }),
      run: async ({ id, done }) => changed(await store.setDone(id, done ?? true))
    })
  )

  addAction(
    defineAction({
      name: 'remove',
      title: 'Remove a task',
      description: 'Removes a task from the user\'s list for good.',
      input: z.object({ id: z.string().describe('The task\'s id, from the list action.') }),
      run: async ({ id }) => changed(await store.remove(id).then(() => ({ removed: id })))
    })
  )
})
