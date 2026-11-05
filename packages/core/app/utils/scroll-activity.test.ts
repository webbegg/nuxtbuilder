import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SCROLLING_ATTRIBUTE, trackScrollActivity, type ScrollMarkTarget } from './scroll-activity'

function element(): ScrollMarkTarget & { attributes: Map<string, string> } {
  const attributes = new Map<string, string>()
  return {
    attributes,
    setAttribute: (name, value) => void attributes.set(name, value),
    removeAttribute: name => void attributes.delete(name)
  }
}

function source() {
  let listener: ((event: { target: unknown }) => void) | undefined
  let options: AddEventListenerOptions | undefined
  return {
    addEventListener: vi.fn((_type: 'scroll', next: (event: { target: unknown }) => void, opts: AddEventListenerOptions) => {
      listener = next
      options = opts
    }),
    removeEventListener: vi.fn(() => {
      listener = undefined
    }),
    scroll: (target: unknown) => listener?.({ target }),
    options: () => options
  }
}

describe('trackScrollActivity', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('marks the scrolled element while it scrolls, and unmarks it after the delay', () => {
    const doc = source()
    const box = element()
    trackScrollActivity(doc, { root: element(), delayMs: 600 })

    doc.scroll(box)
    expect(box.attributes.get(SCROLLING_ATTRIBUTE)).toBe('')

    vi.advanceTimersByTime(599)
    expect(box.attributes.has(SCROLLING_ATTRIBUTE)).toBe(true)
    vi.advanceTimersByTime(1)
    expect(box.attributes.has(SCROLLING_ATTRIBUTE)).toBe(false)
  })

  it('keeps the mark while the scrolling goes on', () => {
    const doc = source()
    const box = element()
    trackScrollActivity(doc, { root: element(), delayMs: 600 })

    doc.scroll(box)
    vi.advanceTimersByTime(500)
    doc.scroll(box)
    vi.advanceTimersByTime(500)
    expect(box.attributes.has(SCROLLING_ATTRIBUTE)).toBe(true)
    vi.advanceTimersByTime(100)
    expect(box.attributes.has(SCROLLING_ATTRIBUTE)).toBe(false)
  })

  it('marks the root when the document itself scrolls', () => {
    const doc = source()
    const root = element()
    trackScrollActivity(doc, { root, delayMs: 600 })

    doc.scroll(doc)
    expect(root.attributes.has(SCROLLING_ATTRIBUTE)).toBe(true)
  })

  it('listens in the capture phase, since scroll events do not bubble', () => {
    const doc = source()
    trackScrollActivity(doc, { root: element() })
    expect(doc.options()).toEqual({ capture: true, passive: true })
  })

  it('stops listening and clears the marks when disposed', () => {
    const doc = source()
    const box = element()
    const stop = trackScrollActivity(doc, { root: element(), delayMs: 600 })

    doc.scroll(box)
    stop()
    expect(doc.removeEventListener).toHaveBeenCalled()
    expect(box.attributes.has(SCROLLING_ATTRIBUTE)).toBe(false)
  })
})
