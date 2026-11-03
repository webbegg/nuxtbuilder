import { describe, expect, it } from 'vitest'
import { COLOR_MODES } from './appearance'
import { COLOR_MODE_OPTIONS, saveErrorToast, themeCards } from './appearance-options'
import { THEME_IDS, themePreset, themeSwatch } from './theme'

describe('appearance options', () => {
  it('offers exactly System, Light and Dark, in that order', () => {
    expect(COLOR_MODE_OPTIONS.map(o => o.label)).toEqual(['System', 'Light', 'Dark'])
    expect(COLOR_MODE_OPTIONS.map(o => o.value).toSorted()).toEqual([...COLOR_MODES].toSorted())
  })

  it('offers a card for every theme, in catalog order, with the preset\'s name, description and swatch', () => {
    const cards = themeCards('light')
    expect(cards.map(c => c.value)).toEqual([...THEME_IDS])
    expect(cards[0]).toEqual({
      label: 'Default',
      value: 'default',
      description: 'The stock theme, everything inherited.',
      swatch: themeSwatch(themePreset('default').doc, 'light')
    })
    expect(cards.find(c => c.value === 'parchment')?.label).toBe('Parchment')
  })

  it('previews the cards in the given colour mode', () => {
    expect(themeCards('dark')[0]!.swatch).toEqual(themeSwatch(themePreset('default').doc, 'dark'))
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
