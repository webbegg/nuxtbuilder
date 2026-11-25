import { describe, expect, it, vi } from 'vitest'
import { handleOpenLinks, type OpenLink, type OpenLinkHandlers } from './open-links'

/** Subscribes `handlers` to a fake `onOpenLink`; returns how to send a link. */
function setup(overrides: Partial<OpenLinkHandlers> = {}) {
  let send: ((link: OpenLink) => void) | undefined
  const handlers: OpenLinkHandlers = {
    // The app's pages: `/planner` (in the shell) and `/calendar/alert` (an alert page).
    route: path =>
      path === '/planner' ? { shell: true } : path === '/calendar/alert' ? { shell: false } : undefined,
    navigate: vi.fn(),
    openSettings: vi.fn(),
    ...overrides
  }
  const onOpenLink = (listener: (link: OpenLink) => void): (() => void) => {
    send = listener
    return () => {}
  }
  handleOpenLinks({ onOpenLink }, handlers)
  return { handlers, send: (link: OpenLink) => send?.(link) }
}

describe('handleOpenLinks', () => {
  it('shows the page a link names', () => {
    const { handlers, send } = setup()
    send({ kind: 'page', path: '/planner' })
    expect(handlers.navigate).toHaveBeenCalledWith('/planner')
  })

  it('ignores a link to a page the app does not have, or to an alert page', () => {
    const { handlers, send } = setup()
    send({ kind: 'page', path: '/nowhere' })
    send({ kind: 'page', path: '/calendar/alert' })
    expect(handlers.navigate).not.toHaveBeenCalled()
  })

  it('opens Settings at the section a link names, or at its first section', () => {
    const { handlers, send } = setup()
    send({ kind: 'settings', section: 'appearance' })
    send({ kind: 'settings' })
    send({ kind: 'settings', section: 'nonexistent' })
    expect(vi.mocked(handlers.openSettings).mock.calls).toEqual([['appearance'], [undefined], [undefined]])
  })

  it('does nothing outside Electron', () => {
    expect(() => handleOpenLinks(undefined, setup().handlers)).not.toThrow()
  })
})
