import { describe, expect, it } from 'vitest'
import { SETTINGS_SECTIONS } from './settings-sections'

describe('settings sections', () => {
  it('lists General then Appearance, the sections of the Settings modal', () => {
    expect(SETTINGS_SECTIONS.map(section => [section.id, section.label])).toEqual([
      ['general', 'General'],
      ['appearance', 'Appearance']
    ])
  })

  it('gives every section an icon for the modal list', () => {
    expect(SETTINGS_SECTIONS.map(section => section.icon)).toEqual(['i-lucide-sliders-horizontal', 'i-lucide-palette'])
  })
})
