// Marks the element that is scrolling with `data-scrolling` until it has been still for a moment,
// so the global scrollbar style (main.css) can show the thumb only while scrolling. It covers every
// native scroller, Nuxt UI's own (dashboard panels, modals, menus) and v-html content included,
// with the same delay as `<AppScrollArea>`'s Reka UI scrollbar.

export const SCROLLING_ATTRIBUTE = 'data-scrolling'
export const SCROLL_HIDE_DELAY_MS = 600

export interface ScrollMarkTarget {
  setAttribute(name: string, value: string): void
  removeAttribute(name: string): void
}

export interface ScrollEventSource {
  addEventListener(type: 'scroll', listener: (event: { target: unknown }) => void, options: AddEventListenerOptions): void
  removeEventListener(type: 'scroll', listener: (event: { target: unknown }) => void, options: AddEventListenerOptions): void
}

const isMarkTarget = (target: unknown): target is ScrollMarkTarget =>
  typeof (target as ScrollMarkTarget | null)?.setAttribute === 'function'

/** Starts tracking; the returned function stops it and clears every mark. */
export function trackScrollActivity(
  source: ScrollEventSource,
  { root, delayMs = SCROLL_HIDE_DELAY_MS }: { root: ScrollMarkTarget, delayMs?: number }
): () => void {
  const timers = new Map<ScrollMarkTarget, ReturnType<typeof setTimeout>>()
  const unmark = (target: ScrollMarkTarget) => {
    clearTimeout(timers.get(target))
    timers.delete(target)
    target.removeAttribute(SCROLLING_ATTRIBUTE)
  }
  // The document's own scroll targets the document, which has no attributes: mark the root.
  const onScroll = ({ target }: { target: unknown }) => {
    const element = isMarkTarget(target) ? target : root
    clearTimeout(timers.get(element))
    element.setAttribute(SCROLLING_ATTRIBUTE, '')
    timers.set(element, setTimeout(() => unmark(element), delayMs))
  }
  // Scroll events do not bubble: only the capture phase sees every scroller's.
  const options = { capture: true, passive: true }
  source.addEventListener('scroll', onScroll, options)
  return () => {
    source.removeEventListener('scroll', onScroll, options)
    for (const target of [...timers.keys()]) unmark(target)
  }
}
