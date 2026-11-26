import { describe, expect, it, vi } from 'vitest'
import { SETTINGS_SECTIONS, settingsSections } from './settings-sections'
import { paletteGroups, shellNavLinks, sidebarCollapsedSize } from './shell'

const notes = { id: 'notes', label: 'Notes', icon: 'i-lucide-notebook', to: '/notes' }
const archive = { id: 'notes', label: 'Archive', to: '/notes/archive' }

describe('shellNavLinks', () => {
  it('puts Home first, matched exactly, then the plugin items in order', () => {
    expect(shellNavLinks([notes, archive])).toEqual([
      { label: 'Home', icon: 'i-lucide-house', to: '/', exact: true },
      { label: 'Notes', icon: 'i-lucide-notebook', to: '/notes', exact: true },
      { label: 'Archive', to: '/notes/archive' }
    ])
  })

  it('matches an item by prefix unless another item lives below it', () => {
    // /notes stays active on /notes/42 unless /notes/archive has its own entry.
    expect(shellNavLinks([notes])[1]).toEqual({ label: 'Notes', icon: 'i-lucide-notebook', to: '/notes' })
  })
})

describe('paletteGroups', () => {
  const groups = (overrides = {}) =>
    paletteGroups({
      nav: shellNavLinks([notes]),
      settings: settingsSections([{ id: 'notes', label: 'Notes', icon: 'i-lucide-notebook' }]),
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
    expect(items.map(item => item.label)).toEqual([...SETTINGS_SECTIONS.map(section => section.label), 'Notes'])
    items[1]!.onSelect?.()
    items[4]!.onSelect?.()
    expect(openSettings.mock.calls).toEqual([['appearance'], ['notes']])
    expect(items[4]!.icon).toBe('i-lucide-notebook')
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
