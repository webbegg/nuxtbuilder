import { describe, expect, it, vi } from 'vitest'
import { SETTINGS_SECTIONS } from './settings-sections'
import { paletteGroups, shellNavLinks, sidebarCollapsedSize } from './shell'

const notes = { id: 'notes', label: 'Notes', icon: 'i-lucide-notebook', to: '/notes' }
const archive = { id: 'notes', label: 'Archive', to: '/notes/archive' }

describe('shellNavLinks', () => {
  it('puts Home first, matched exactly, then the plugin items in order', () => {
    expect(shellNavLinks([notes, archive])).toEqual([
      { label: 'Home', icon: 'i-lucide-house', to: '/', exact: true },
      { label: 'Notes', icon: 'i-lucide-notebook', to: '/notes' },
      { label: 'Archive', to: '/notes/archive' }
    ])
  })
})

describe('paletteGroups', () => {
  const groups = (overrides = {}) =>
    paletteGroups({
      nav: shellNavLinks([notes]),
      openSettings: vi.fn(),
      setColorMode: vi.fn(),
      ...overrides
    })

  it('offers the pages, the Settings sections and the color modes, in that order', () => {
    expect(groups().map(group => group.id)).toEqual(['go-to', 'settings', 'appearance'])
  })

  it('goes to each nav link', () => {
    expect(groups()[0]!.items).toEqual([
      { label: 'Home', icon: 'i-lucide-house', to: '/' },
      { label: 'Notes', icon: 'i-lucide-notebook', to: '/notes' }
    ])
  })

  it('opens each Settings section', () => {
    const openSettings = vi.fn()
    const items = groups({ openSettings })[1]!.items
    expect(items.map(item => item.label)).toEqual(SETTINGS_SECTIONS.map(section => section.label))
    items[1]!.onSelect?.()
    expect(openSettings).toHaveBeenCalledWith('appearance')
  })

  it('switches the color mode through the saved appearance', () => {
    const setColorMode = vi.fn()
    const items = groups({ setColorMode })[2]!.items
    expect(items.map(item => item.label)).toEqual(['Light mode', 'Dark mode', 'System mode'])
    items[1]!.onSelect?.()
    expect(setColorMode).toHaveBeenCalledWith('dark')
  })
})

describe('sidebarCollapsedSize', () => {
  it('keeps the collapsed rail wide enough for the macOS window buttons', () => {
    expect(sidebarCollapsedSize('darwin')).toBe(5)
    expect(sidebarCollapsedSize('win32')).toBe(4)
    expect(sidebarCollapsedSize(undefined)).toBe(4)
  })
})
