import { describe, expect, it } from 'vitest'
import { SETTINGS_SECTIONS, pluginSectionsOf, settingsSectionOf, settingsSections } from './settings-sections'

describe('settings sections', () => {
  it('lists General, Appearance, Integrations then Notifications, the sections of the Settings modal', () => {
    expect(SETTINGS_SECTIONS.map(section => [section.id, section.label])).toEqual([
      ['general', 'General'],
      ['appearance', 'Appearance'],
      ['integrations', 'Integrations'],
      ['notifications', 'Notifications']
    ])
  })

  it('gives every section an icon for the modal list', () => {
    expect(SETTINGS_SECTIONS.map(section => section.icon)).toEqual([
      'i-lucide-sliders-horizontal',
      'i-lucide-palette',
      'i-lucide-plug',
      'i-lucide-bell'
    ])
  })
})

describe('settingsSections', () => {
  it('lists the built-in sections, then the plugins\' own pages in plugin order', () => {
    const list = settingsSections([
      { id: 'notes', label: 'Notes', icon: 'i-lucide-notebook' },
      { id: 'clock', label: 'Clock' }
    ])
    expect(list.map(section => [section.id, section.plugin])).toEqual([
      ['general', false],
      ['appearance', false],
      ['integrations', false],
      ['notifications', false],
      ['notes', true],
      ['clock', true]
    ])
    expect(list.at(-2)).toEqual({ id: 'notes', label: 'Notes', icon: 'i-lucide-notebook', plugin: true })
  })

  it('gives a page without an icon the plugin icon', () => {
    expect(settingsSections([{ id: 'clock', label: 'Clock' }]).at(-1)?.icon).toBe('i-lucide-puzzle')
  })
})

describe('settingsSectionOf', () => {
  const list = settingsSections([{ id: 'notes', label: 'Notes' }])

  it('finds the section an id names, built-in or a plugin page', () => {
    expect(settingsSectionOf(list, 'appearance').id).toBe('appearance')
    expect(settingsSectionOf(list, 'notes').id).toBe('notes')
  })

  // A plugin that went away, a typo, or Settings closed: the modal shows General.
  it('shows the first section for an id the app does not have, or none', () => {
    expect(settingsSectionOf(list, 'gone').id).toBe('general')
    expect(settingsSectionOf(list, undefined).id).toBe('general')
  })
})

describe('pluginSectionsOf', () => {
  const load = async () => ({ default: {} })
  const list = [
    { id: 'jira', key: 'jira:0', section: 'integrations', load },
    { id: 'calendar', key: 'calendar:0', section: 'general', load },
    { id: 'jira', key: 'jira:1', section: 'notifications', load },
    { id: 'github', key: 'github:0', section: 'integrations', load }
  ] as const

  it('keeps the sections plugins add to one Settings section, in plugin order', () => {
    expect(pluginSectionsOf(list, 'integrations').map(section => section.key)).toEqual(['jira:0', 'github:0'])
    expect(pluginSectionsOf(list, 'general').map(section => section.key)).toEqual(['calendar:0'])
    expect(pluginSectionsOf(list, 'notifications').map(section => section.key)).toEqual(['jira:1'])
  })

  it('finds none for a section no plugin adds to', () => {
    expect(pluginSectionsOf(list, 'appearance')).toEqual([])
  })
})
