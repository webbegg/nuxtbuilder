import { describe, expect, it } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createTaskStore, MAX_TASKS, MAX_TITLE_LENGTH, type Task } from './tasks'

/** A store on a fake context's storage, with ids `t1, t2...` and a clock that moves 1 s per task. */
function setup(stored?: Task[]) {
  const ctx = fakeDesktopMainContext()
  if (stored) ctx.storedValues.set('tasks', stored)
  let id = 0
  let now = Date.UTC(2026, 10, 26, 9)
  const store = createTaskStore(ctx.storage, { newId: () => `t${++id}`, now: () => (now += 1000) })
  return { ctx, store }
}

describe('the task store', () => {
  it('starts empty', async () => {
    expect(await setup().store.list()).toEqual([])
  })

  it('adds a task, trimmed, open, newest first, and keeps it', async () => {
    const { ctx, store } = setup()
    await store.add({ title: '  Ship the release ' })
    const added = await store.add({ title: 'Write the notes', notes: 'Link the PRs' })

    expect(added).toEqual({
      id: 't2',
      title: 'Write the notes',
      notes: 'Link the PRs',
      done: false,
      createdAt: '2026-11-26T09:00:02.000Z'
    })
    expect((await store.list()).map((task) => task.title)).toEqual(['Write the notes', 'Ship the release'])
    expect(ctx.storedValues.get('tasks')).toHaveLength(2)
  })

  it('lists the open or the done tasks only', async () => {
    const { store } = setup()
    await store.add({ title: 'A' })
    const b = await store.add({ title: 'B' })
    await store.setDone(b.id, true)

    expect((await store.list('open')).map((task) => task.title)).toEqual(['A'])
    expect((await store.list('done')).map((task) => task.title)).toEqual(['B'])
  })

  it('marks a task done and open again', async () => {
    const { store } = setup()
    const task = await store.add({ title: 'A' })
    expect(await store.setDone(task.id, true)).toMatchObject({ id: task.id, done: true })
    expect(await store.setDone(task.id, false)).toMatchObject({ done: false })
  })

  it('removes a task', async () => {
    const { store } = setup()
    const task = await store.add({ title: 'A' })
    await store.remove(task.id)
    expect(await store.list()).toEqual([])
  })

  it('refuses an unknown task id', async () => {
    const { store } = setup()
    await expect(store.setDone('nope', true)).rejects.toThrow('There is no task "nope".')
    await expect(store.remove('nope')).rejects.toThrow('There is no task "nope".')
  })

  it.each([
    ['an empty title', { title: '  ' }, /title/],
    ['a long title', { title: 'x'.repeat(MAX_TITLE_LENGTH + 1) }, /title/],
    ['a title that is not a string', { title: 3 }, /title/],
    ['notes that are not a string', { title: 'A', notes: 3 }, /notes/]
  ])('refuses %s', async (_case, input, message) => {
    await expect(setup().store.add(input as never)).rejects.toThrow(message)
  })

  it(`keeps at most ${MAX_TASKS} tasks`, async () => {
    const stored = Array.from({ length: MAX_TASKS }, (_, index): Task => ({
      id: `old${index}`,
      title: `Old ${index}`,
      done: false,
      createdAt: '2026-01-01T00:00:00.000Z'
    }))
    await expect(setup(stored).store.add({ title: 'One more' })).rejects.toThrow(/at most 500/)
  })

  it('reads only the valid tasks of what is stored', async () => {
    const valid: Task = { id: 'a', title: 'A', done: false, createdAt: '2026-01-01T00:00:00.000Z' }
    const { store } = setup([valid, { id: 2 } as never, null as never])
    expect(await store.list()).toEqual([valid])
  })

  it('loses no change when several overlap, such as the assistant adding three tasks at once', async () => {
    const { store } = setup()
    const first = await store.add({ title: 'First' })
    await Promise.all([
      store.add({ title: 'A' }),
      store.add({ title: 'B' }),
      store.setDone(first.id, true),
      store.add({ title: 'C' })
    ])
    const tasks = await store.list()
    expect(tasks.map((task) => task.title).sort()).toEqual(['A', 'B', 'C', 'First'])
    expect(tasks.find((task) => task.id === first.id)?.done).toBe(true)
  })

  it('goes on after a change that failed', async () => {
    const { store } = setup()
    await expect(store.remove('nope')).rejects.toThrow(/no task/)
    await store.add({ title: 'Still works' })
    expect((await store.list()).map((task) => task.title)).toEqual(['Still works'])
  })
})
