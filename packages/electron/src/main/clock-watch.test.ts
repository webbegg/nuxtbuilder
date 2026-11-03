import { describe, expect, it, vi, type Mock } from 'vitest'
import { CLOCK_CHECK_MS, CLOCK_TOLERANCE_MS, watchClockChanges } from './clock-watch'

interface Setup {
  onChange: Mock<() => void>
  stop: () => void
  clearInterval: Mock<(interval: unknown) => void>
  check(ms?: number, jump?: number): void
  setZone(next: string): void
}

/** Fake clock sources and one fake interval, ticked by hand. */
function setup(): Setup {
  let wall = Date.UTC(2026, 10, 3, 9, 0, 0)
  let monotonic = 1_000
  let zone = 'Europe/Madrid +60'
  let tick: (() => void) | undefined
  const clearInterval = vi.fn(() => void (tick = undefined))
  const onChange = vi.fn()
  const stop = watchClockChanges(onChange, {
    wallNow: () => wall,
    monotonicNow: () => monotonic,
    timeZone: () => zone,
    setInterval: (fn, ms) => {
      expect(ms).toBe(CLOCK_CHECK_MS)
      tick = fn
      return 'interval'
    },
    clearInterval
  })
  return {
    onChange,
    stop,
    clearInterval,
    /** One check after `ms` of real time, with the wall clock moved `jump` ms more. */
    check(ms = CLOCK_CHECK_MS, jump = 0) {
      monotonic += ms
      wall += ms + jump
      tick?.()
    },
    setZone(next: string) {
      zone = next
    }
  }
}

describe('watchClockChanges', () => {
  it('stays quiet while the wall clock keeps time', () => {
    const clock = setup()
    clock.check()
    clock.check(CLOCK_CHECK_MS, CLOCK_TOLERANCE_MS)
    clock.check(CLOCK_CHECK_MS, -CLOCK_TOLERANCE_MS)
    expect(clock.onChange).not.toHaveBeenCalled()
  })

  it.each([
    ['forward', 60 * 60_000],
    ['back', -60 * 60_000],
    ['forward by more than the tolerance', CLOCK_TOLERANCE_MS + 1]
  ])('reports the wall clock being set %s', (_case, jump) => {
    const clock = setup()
    clock.check(CLOCK_CHECK_MS, jump)
    expect(clock.onChange).toHaveBeenCalledOnce()
  })

  it('reports a jump once, then measures from the new time', () => {
    const clock = setup()
    clock.check(CLOCK_CHECK_MS, 60 * 60_000)
    clock.check()
    clock.check()
    expect(clock.onChange).toHaveBeenCalledOnce()
  })

  it('reports a time zone change', () => {
    const clock = setup()
    clock.setZone('America/New_York -300')
    clock.check()
    clock.check()
    expect(clock.onChange).toHaveBeenCalledOnce()
  })

  it('stops checking when stopped', () => {
    const clock = setup()
    clock.stop()
    expect(clock.clearInterval).toHaveBeenCalledWith('interval')
    clock.check(CLOCK_CHECK_MS, 60 * 60_000)
    expect(clock.onChange).not.toHaveBeenCalled()
  })
})
