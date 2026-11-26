import { describe, expect, it, vi } from 'vitest'
import { followUpdate } from './update'

const AVAILABLE: DesktopUpdateState = { status: 'available', version: '1.3.0', checkedAt: 1 }

/** A fake desktop whose `getUpdate` resolves when told, and whose pushes are sent by hand. */
function fakeDesktop() {
  let push: ((state: DesktopUpdateState) => void) | undefined
  let answer!: (state: DesktopUpdateState) => void
  const unsubscribe = vi.fn()
  const desktop = {
    getUpdate: vi.fn(() => new Promise<DesktopUpdateState>(resolve => (answer = resolve))),
    onUpdate: vi.fn((listener: (state: DesktopUpdateState) => void) => {
      push = listener
      return unsubscribe
    })
  }
  return { desktop, unsubscribe, push: (state: DesktopUpdateState) => push?.(state), answer: (state: DesktopUpdateState) => answer(state) }
}

describe('followUpdate', () => {
  it('shows the current state, then each new one', async () => {
    const { desktop, push, answer } = fakeDesktop()
    const set = vi.fn()
    followUpdate(desktop, set)

    answer(AVAILABLE)
    await Promise.resolve()
    push({ status: 'checking' })

    expect(set.mock.calls).toEqual([[AVAILABLE], [{ status: 'checking' }]])
  })

  it('keeps a state pushed while it asked, over the older answer', async () => {
    const { desktop, push, answer } = fakeDesktop()
    const set = vi.fn()
    followUpdate(desktop, set)

    push(AVAILABLE)
    answer({ status: 'checking' })
    await Promise.resolve()

    expect(set.mock.calls).toEqual([[AVAILABLE]])
  })

  it('stops following when told, and does nothing outside Electron', () => {
    const { desktop, unsubscribe } = fakeDesktop()
    followUpdate(desktop, vi.fn())()
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(() => followUpdate(undefined, vi.fn())()).not.toThrow()
  })
})
