import { describe, expect, it, vi } from 'vitest'
import { createConfirmQueue } from './confirm-queue'

describe('createConfirmQueue', () => {
  it('shows a request until it is answered, resolving with the answer', async () => {
    const queue = createConfirmQueue()
    const answer = queue.ask({ title: 'Delete it?' })

    expect(queue.current()).toMatchObject({ title: 'Delete it?' })
    queue.answer(true)

    await expect(answer).resolves.toBe(true)
    expect(queue.current()).toBeUndefined()
  })

  it('fills in the default labels and color', () => {
    const queue = createConfirmQueue()
    void queue.ask({ title: 'Continue?' })

    expect(queue.current()).toEqual({
      title: 'Continue?',
      description: undefined,
      confirmLabel: 'Confirm',
      cancelLabel: 'Cancel',
      color: 'primary',
      icon: undefined
    })
  })

  it('asks one question at a time: the next waits until the shown one is answered', async () => {
    const queue = createConfirmQueue()
    const first = queue.ask({ title: 'First?' })
    const second = queue.ask({ title: 'Second?', confirmLabel: 'Go', color: 'error' })

    expect(queue.current()?.title).toBe('First?')
    queue.answer(false)
    await expect(first).resolves.toBe(false)

    expect(queue.current()).toMatchObject({ title: 'Second?', confirmLabel: 'Go', color: 'error' })
    queue.answer(true)
    await expect(second).resolves.toBe(true)
  })

  it('tells its listener each time the shown request changes', () => {
    const queue = createConfirmQueue()
    const listener = vi.fn()
    queue.subscribe(listener)

    void queue.ask({ title: 'First?' })
    void queue.ask({ title: 'Second?' })
    expect(listener).toHaveBeenCalledTimes(1)

    queue.answer(true)
    queue.answer(true)
    expect(listener).toHaveBeenCalledTimes(3)
  })

  it('stops telling a listener that unsubscribed', () => {
    const queue = createConfirmQueue()
    const listener = vi.fn()
    const unsubscribe = queue.subscribe(listener)

    unsubscribe()
    void queue.ask({ title: 'First?' })
    expect(listener).not.toHaveBeenCalled()
  })

  it('ignores an answer meant for a question that is no longer shown', async () => {
    const queue = createConfirmQueue()
    const first = queue.ask({ title: 'First?' })
    const second = queue.ask({ title: 'Second?' })
    const shownFirst = queue.current()!

    queue.answer(true, shownFirst)
    queue.answer(false, shownFirst)

    await expect(first).resolves.toBe(true)
    expect(queue.current()?.title).toBe('Second?')
    queue.answer(true, queue.current())
    await expect(second).resolves.toBe(true)
  })

  it('ignores an answer when nothing is asked', () => {
    const queue = createConfirmQueue()
    expect(() => queue.answer(true)).not.toThrow()
    expect(queue.current()).toBeUndefined()
  })

  it('needs a title', () => {
    const queue = createConfirmQueue()
    expect(() => queue.ask({ title: '  ' })).toThrow('A confirmation needs a title.')
  })
})
