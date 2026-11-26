import { describe, expect, it, vi } from 'vitest'
import { handleOpenLinks, shellPagePath, type OpenLink, type OpenLinkHandlers, type ResolvedPage } from './open-links'
import { settingsSections } from './settings-sections'

/** Subscribes `handlers` to a fake `onOpenLink`; returns how to send a link. */
function setup(overrides: Partial<OpenLinkHandlers> = {}) {
  let send: ((link: OpenLink) => void) | undefined
  const handlers: OpenLinkHandlers = {
    // The app's shell pages: `/planner` only.
    page: path => (path === '/planner' ? '/planner' : undefined),
    navigate: vi.fn(),
    openSettings: vi.fn(),
    // The built-in sections, plus the `notes` plugin's own page.
    settingsSections: settingsSections([{ id: 'notes', label: 'Notes' }]),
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

  it('ignores a link to a page the app does not show in its shell', () => {
    const { handlers, send } = setup()
    send({ kind: 'page', path: '/nowhere' })
    expect(handlers.navigate).not.toHaveBeenCalled()
  })

  it('opens Settings at the section a link names, or at its first section', () => {
    const { handlers, send } = setup()
    send({ kind: 'settings', section: 'appearance' })
    send({ kind: 'settings' })
    send({ kind: 'settings', section: 'nonexistent' })
    send({ kind: 'settings', section: 'notes' })
    expect(vi.mocked(handlers.openSettings).mock.calls).toEqual([['appearance'], [undefined], [undefined], ['notes']])
  })

  it('does nothing outside Electron', () => {
    expect(() => handleOpenLinks(undefined, setup().handlers)).not.toThrow()
  })
})

// Resolved routes as vue-router gives them for the app's routes: `/hello`, `/chat/:id`, the
// alert page `/calendar/alert` (`shell: false`) and a catch-all `/:pathMatch(.*)*`.
const record = (path: string) => ({ path })
const ROUTES: Record<string, ResolvedPage> = {
  '/hello': { matched: [record('/hello')], params: {}, meta: {} },
  // Routes match regardless of case; the record keeps its own path.
  '/HELLO': { matched: [record('/hello')], params: {}, meta: {} },
  '/chat/attacker-chosen-id': { matched: [record('/chat/:id')], params: { id: 'attacker-chosen-id' }, meta: {} },
  '/calendar/alert': { matched: [record('/calendar/alert')], params: {}, meta: { shell: false } },
  '/nope': { matched: [record('/:pathMatch(.*)*')], params: { pathMatch: ['nope'] }, meta: {} },
  '/missing': { matched: [], params: {}, meta: {} }
}
const resolve = (path: string): ResolvedPage => ROUTES[path]!

describe('shellPagePath', () => {
  it('is the path of a static shell page, as the app declares it', () => {
    expect(shellPagePath(resolve, '/hello')).toBe('/hello')
    expect(shellPagePath(resolve, '/HELLO')).toBe('/hello')
  })

  // A link must not choose a record: the page would act on what any web page put there.
  it('refuses a page whose path carries params, a catch-all included', () => {
    expect(shellPagePath(resolve, '/chat/attacker-chosen-id')).toBeUndefined()
    expect(shellPagePath(resolve, '/nope')).toBeUndefined()
  })

  it('refuses an alert page and a path no page has', () => {
    expect(shellPagePath(resolve, '/calendar/alert')).toBeUndefined()
    expect(shellPagePath(resolve, '/missing')).toBeUndefined()
  })
})
