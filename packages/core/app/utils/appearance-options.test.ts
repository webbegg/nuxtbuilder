import { describe, expect, it } from 'vitest'
import { COLOR_MODES } from './appearance'
import { COLOR_MODE_OPTIONS, THEME_OPTIONS, saveErrorToast } from './appearance-options'
import { THEME_IDS } from './theme'

describe('appearance options', () => {
  it('offers exactly System, Light and Dark, in that order', () => {
    expect(COLOR_MODE_OPTIONS.map(o => o.label)).toEqual(['System', 'Light', 'Dark'])
    expect(COLOR_MODE_OPTIONS.map(o => o.value).toSorted()).toEqual([...COLOR_MODES].toSorted())
  })

  it('offers every theme, in catalog order, labelled with the preset\'s name and description', () => {
    expect(THEME_OPTIONS.map(o => o.value)).toEqual([...THEME_IDS])
    expect(THEME_OPTIONS[0]).toEqual({
      label: 'Default',
      value: 'default',
      description: 'The stock theme, everything inherited.'
    })
    expect(THEME_OPTIONS.find(o => o.value === 'parchment')?.label).toBe('Parchment')
  })
})

describe('saveErrorToast', () => {
  it('uses fixed, user-facing text and takes no error, so raw IPC errors never reach the UI', () => {
    expect(saveErrorToast.length).toBe(0)
    expect(saveErrorToast()).toEqual({
      title: 'Could not save appearance',
      description: 'Your previous settings were restored.',
      color: 'error'
    })
  })
})
