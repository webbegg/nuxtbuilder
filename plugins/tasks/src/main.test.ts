import { describe, expect, it } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import register from './main'
import { TASK_CHANNELS, type Task } from './tasks'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/tasks' } }

async function setup() {
  const ctx = fakeDesktopMainContext({}, { pluginId: 'tasks' })
  await register(ctx)
  const call = (channel: string, ...args: unknown[]) =>
    Promise.resolve().then(() => ctx.handlers.get(channel)!(EVENT, ...args))
  /** The lists pushed on `changed`, as titles. */
  const pushedTitles = () =>
    ctx.pushed
      .filter(({ channel }) => channel === TASK_CHANNELS.changed)
      .map(({ data }) => (data as Task[]).map((task) => task.title))
  return { ctx, call, pushedTitles }
}

describe('the tasks channels', () => {
  it('adds, lists, completes and removes tasks, pushing the list after each change', async () => {
    const { call, pushedTitles } = await setup()
    const task = (await call(TASK_CHANNELS.add, { title: 'Ship' })) as Task
    await call(TASK_CHANNELS.add, { title: 'Write notes' })
    await call(TASK_CHANNELS.setDone, { id: task.id, done: true })

    expect(((await call(TASK_CHANNELS.list, 'open')) as Task[]).map((t) => t.title)).toEqual(['Write notes'])
    await call(TASK_CHANNELS.remove, task.id)
    expect(pushedTitles()).toEqual([['Ship'], ['Write notes', 'Ship'], ['Write notes', 'Ship'], ['Write notes']])
  })

  it.each([
    [TASK_CHANNELS.list, 'later'],
    [TASK_CHANNELS.setDone, { id: 'a', done: 'yes' }],
    [TASK_CHANNELS.setDone, null],
    [TASK_CHANNELS.remove, 42]
  ])('refuses %s with %j from the page', async (channel, argument) => {
    const { call } = await setup()
    await expect(call(channel, argument)).rejects.toThrow(/Plugin "tasks" cannot/)
  })
})

describe('the tasks actions', () => {
  it('reports a saved change as done even when pushing the list fails', async () => {
    const ctx = fakeDesktopMainContext({}, { pluginId: 'tasks' })
    ctx.push = () => {
      throw new Error('window gone')
    }
    await register(ctx)
    await expect(ctx.runAction('add', { title: 'Saved' })).resolves.toMatchObject({ title: 'Saved' })
    expect((await ctx.runAction('list', { filter: 'all' })) as Task[]).toHaveLength(1)
  })

  it('lets the assistant read the list without asking, and asks before any change', async () => {
    const { ctx } = await setup()
    expect([...ctx.actions.values()].map(({ name, readOnly }) => ({ name, readOnly: readOnly === true }))).toEqual([
      { name: 'list', readOnly: true },
      { name: 'add', readOnly: false },
      { name: 'complete', readOnly: false },
      { name: 'remove', readOnly: false }
    ])
  })

  it('runs the same store as the page, and pushes each change to the open pages', async () => {
    const { ctx, call, pushedTitles } = await setup()
    const added = (await ctx.runAction('add', { title: 'Book the venue', notes: 'Friday' })) as Task
    expect(added).toMatchObject({ title: 'Book the venue', notes: 'Friday', done: false })

    await ctx.runAction('complete', { id: added.id })
    expect(await ctx.runAction('list', { filter: 'done' })).toEqual([expect.objectContaining({ id: added.id })])
    expect(await ctx.runAction('list', {})).toEqual([])

    await ctx.runAction('remove', { id: added.id })
    expect(await call(TASK_CHANNELS.list, 'all')).toEqual([])
    expect(pushedTitles()).toEqual([['Book the venue'], ['Book the venue'], []])
  })

  it('reopens a task with complete done: false', async () => {
    const { ctx } = await setup()
    const added = (await ctx.runAction('add', { title: 'A' })) as Task
    await ctx.runAction('complete', { id: added.id })
    expect(await ctx.runAction('complete', { id: added.id, done: false })).toMatchObject({ done: false })
  })

  it('refuses input the schema does not take', async () => {
    const { ctx } = await setup()
    await expect(ctx.runAction('add', { title: 7 })).rejects.toThrow(/Invalid input.*title/)
    await expect(ctx.runAction('list', { filter: 'later' })).rejects.toThrow(/Invalid input.*filter/)
  })
})
