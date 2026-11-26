import { describe, expect, it, vi } from 'vitest'
import { fakeClock } from '@nuxtbuilder/kit/testing'
import {
  COMMAND_TIMEOUT_MS,
  createPageCommands,
  MAX_COMMANDS,
  pageCommandsOf,
  type PageCommandRequest
} from './page-commands'

const MAIN = { id: 'main-window' }
const ALERT = { id: 'alert-window' }
const NEW_TASK = { id: 'tasks.new', label: 'New task' }

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- a test fixture
function setup({ windowOpen = true } = {}) {
  const clock = fakeClock(0)
  const sent: PageCommandRequest[] = []
  let next = 0
  const commands = createPageCommands({
    isMainWindow: (sender) => sender === MAIN,
    send: (request) => {
      if (!windowOpen) return false
      sent.push(request)
      return true
    },
    timers: clock.timers,
    newRequestId: () => `r${++next}`
  })
  return { commands, sent, clock }
}

describe('pageCommandsOf', () => {
  it('takes a list of ids and labels, dropping any other field', () => {
    expect(pageCommandsOf([{ ...NEW_TASK, run: 'x' }])).toEqual([NEW_TASK])
  })

  it('refuses anything else', () => {
    for (const value of [
      null,
      'tasks.new',
      [{ id: 'a' }],
      [{ id: 1, label: 'A' }],
      [{ id: '', label: 'A' }],
      [{ id: 'a', label: '' }],
      [{ id: 'a'.repeat(101), label: 'A' }],
      [{ id: 'a', label: 'A'.repeat(101) }],
      [NEW_TASK, NEW_TASK],
      Array.from({ length: MAX_COMMANDS + 1 }, (_, index) => ({ id: `c${index}`, label: 'C' }))
    ]) {
      expect(pageCommandsOf(value), JSON.stringify(value)?.slice(0, 60)).toBeUndefined()
    }
  })
})

describe('createPageCommands', () => {
  it('keeps the list the main window last published, and ignores other windows', () => {
    const { commands } = setup()
    expect(commands.list()).toEqual([])
    commands.publish(MAIN, [NEW_TASK])
    commands.publish(ALERT, [])
    expect(commands.list()).toEqual([NEW_TASK])
    expect(Object.isFrozen(commands.list())).toBe(true)
  })

  it('offers no commands after the main window publishes a malformed list, rather than a stale one', () => {
    const { commands } = setup()
    commands.publish(MAIN, [NEW_TASK])
    commands.publish(MAIN, 'nonsense')
    expect(commands.list()).toEqual([])
  })

  it('asks the main window to run a command, and resolves on its answer', async () => {
    const { commands, sent } = setup()
    commands.publish(MAIN, [NEW_TASK])
    const ran = commands.run('tasks.new')
    expect(sent).toEqual([{ requestId: 'r1', id: 'tasks.new' }])

    commands.done(ALERT, { requestId: 'r1' })
    commands.done(MAIN, { requestId: 'r2' })
    commands.done(MAIN, { requestId: 'r1' })
    await expect(ran).resolves.toBeUndefined()
  })

  it('rejects with the error the page answers', async () => {
    const { commands } = setup()
    commands.publish(MAIN, [NEW_TASK])
    const ran = commands.run('tasks.new')
    commands.done(MAIN, { requestId: 'r1', error: 'The form is open already.' })
    await expect(ran).rejects.toThrow('The command "tasks.new" failed: The form is open already.')
  })

  it('refuses a command the page does not offer, or with no main window, sending nothing', async () => {
    const { commands, sent } = setup()
    await expect(commands.run('tasks.new')).rejects.toThrow('The page has no command "tasks.new".')
    const closed = setup({ windowOpen: false })
    closed.commands.publish(MAIN, [NEW_TASK])
    await expect(closed.commands.run('tasks.new')).rejects.toThrow('No page is ready')
    expect(sent).toEqual([])
  })

  it('fails a run whose send throws, leaving no timer behind', async () => {
    const clock = fakeClock(0)
    const commands = createPageCommands({
      isMainWindow: (sender) => sender === MAIN,
      send: () => {
        throw new Error('Object has been destroyed')
      },
      timers: clock.timers
    })
    commands.publish(MAIN, [NEW_TASK])
    await expect(commands.run('tasks.new')).rejects.toThrow('Object has been destroyed')
    expect(clock.pendingTimers()).toBe(0)
  })

  it(`gives up after ${COMMAND_TIMEOUT_MS} ms without an answer, and ignores a late one`, async () => {
    const { commands, clock } = setup()
    commands.publish(MAIN, [NEW_TASK])
    const ran = commands.run('tasks.new')
    const rejected = expect(ran).rejects.toThrow(/did not answer .* it may still be running/)
    await clock.advance(COMMAND_TIMEOUT_MS)
    await rejected
    expect(() => commands.done(MAIN, { requestId: 'r1' })).not.toThrow()
  })

  it('stops waiting when the signal aborts, and sends nothing for an aborted one', async () => {
    const { commands, sent } = setup()
    commands.publish(MAIN, [NEW_TASK])
    const controller = new AbortController()
    const ran = commands.run('tasks.new', { signal: controller.signal })
    controller.abort()
    await expect(ran).rejects.toThrow('stopped')
    await expect(commands.run('tasks.new', { signal: controller.signal })).rejects.toThrow(
      'stopped'
    )
    expect(sent).toHaveLength(1)
  })

  it('forgets the list and fails the waiting requests when the page goes away', async () => {
    const { commands } = setup()
    commands.publish(MAIN, [NEW_TASK])
    const ran = commands.run('tasks.new')
    commands.clear()
    await expect(ran).rejects.toThrow('The page went away')
    expect(commands.list()).toEqual([])
  })

  it('ignores a malformed answer', () => {
    const { commands } = setup()
    const onError = vi.fn()
    commands.publish(MAIN, [NEW_TASK])
    commands.run('tasks.new').catch(onError)
    for (const reply of [null, 'r1', { requestId: 1 }, { requestId: 'r1', error: 5 }]) {
      expect(() => commands.done(MAIN, reply)).not.toThrow()
    }
    expect(onError).not.toHaveBeenCalled()
  })
})
