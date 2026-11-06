import { describe, expect, it } from 'vitest'
import { SETTINGS_SECTIONS, pluginSectionsOf } from './settings-sections'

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
