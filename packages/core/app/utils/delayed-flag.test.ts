import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDelayedFlag } from './delayed-flag'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function flag(options?: { delay?: number, minimum?: number }) {
  const shown: boolean[] = []
  const delayed = createDelayedFlag(value => shown.push(value), options)
  return { delayed, shown }
}

describe('createDelayedFlag', () => {
  it('never shows a load that ends before the delay', () => {
    const { delayed, shown } = flag({ delay: 150, minimum: 400 })
    delayed.set(true)
    vi.advanceTimersByTime(149)
    delayed.set(false)
    vi.runAllTimers()

    expect(shown).toEqual([])
  })

  it('shows a load still going after the delay', () => {
    const { delayed, shown } = flag({ delay: 150, minimum: 400 })
    delayed.set(true)
    vi.advanceTimersByTime(150)

    expect(shown).toEqual([true])
  })

  it('keeps it shown for the minimum time, so it does not flash', () => {
    const { delayed, shown } = flag({ delay: 150, minimum: 400 })
    delayed.set(true)
    vi.advanceTimersByTime(200)
    delayed.set(false)
    vi.advanceTimersByTime(349)
    expect(shown).toEqual([true])

    vi.advanceTimersByTime(1)
    expect(shown).toEqual([true, false])
  })

  it('hides at once when the load ends after the minimum time', () => {
    const { delayed, shown } = flag({ delay: 150, minimum: 400 })
    delayed.set(true)
    vi.advanceTimersByTime(1000)
    delayed.set(false)

    expect(shown).toEqual([true, false])
  })

  it('stays shown when a new load starts while it waits out the minimum', () => {
    const { delayed, shown } = flag({ delay: 150, minimum: 400 })
    delayed.set(true)
    vi.advanceTimersByTime(200)
    delayed.set(false)
    vi.advanceTimersByTime(100)
    delayed.set(true)
    vi.runAllTimers()

    expect(shown).toEqual([true])
  })

  it('ignores repeated values', () => {
    const { delayed, shown } = flag()
    delayed.set(false)
    delayed.set(true)
    delayed.set(true)
    vi.runAllTimers()

    expect(shown).toEqual([true])
  })

  it('leaves no timer behind once stopped', () => {
    const { delayed, shown } = flag()
    delayed.set(true)
    delayed.stop()
    vi.runAllTimers()

    expect(shown).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })
})
