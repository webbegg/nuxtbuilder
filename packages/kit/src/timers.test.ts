import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_TIMER_DELAY_MS, nodeTimers, type DesktopTimers } from './main'

afterEach(() => {
  vi.useRealTimers()
})

describe('nodeTimers', () => {
  it('runs a callback after its delay, and not once cleared', () => {
    vi.useFakeTimers()
    const timers: DesktopTimers = nodeTimers
    const fired = vi.fn()
    const cleared = vi.fn()
    timers.setTimeout(fired, 1000)
    timers.clearTimeout(timers.setTimeout(cleared, 1000))

    vi.advanceTimersByTime(999)
    expect(fired).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(fired).toHaveBeenCalledOnce()
    expect(cleared).not.toHaveBeenCalled()
  })

  it('does not fire a delay above the 32-bit limit at once, as a plain setTimeout would', async () => {
    const fired = vi.fn()
    const timer = nodeTimers.setTimeout(fired, MAX_TIMER_DELAY_MS + 1)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(fired).not.toHaveBeenCalled()
    nodeTimers.clearTimeout(timer)
  })

  it('fires a delay above the limit once the whole delay has passed', () => {
    vi.useFakeTimers()
    const fired = vi.fn()
    const delay = 3 * MAX_TIMER_DELAY_MS + 5
    nodeTimers.setTimeout(fired, delay)

    vi.advanceTimersByTime(delay - 1)
    expect(fired).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(fired).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cancels a delay above the limit after it was re-armed', () => {
    vi.useFakeTimers()
    const fired = vi.fn()
    const timer = nodeTimers.setTimeout(fired, 2 * MAX_TIMER_DELAY_MS)

    vi.advanceTimersByTime(MAX_TIMER_DELAY_MS + 1)
    nodeTimers.clearTimeout(timer)
    vi.advanceTimersByTime(MAX_TIMER_DELAY_MS)
    expect(fired).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores clearing a timer that already fired or is not one of its timers', () => {
    vi.useFakeTimers()
    const timer = nodeTimers.setTimeout(() => {}, 10)
    vi.advanceTimersByTime(10)
    expect(() => nodeTimers.clearTimeout(timer)).not.toThrow()
    expect(() => nodeTimers.clearTimeout(undefined)).not.toThrow()
  })
})
