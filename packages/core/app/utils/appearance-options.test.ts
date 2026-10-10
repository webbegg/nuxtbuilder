import { describe, expect, it } from 'vitest'
import { COLOR_MODES, NEUTRAL_COLORS, PRIMARY_COLORS } from './appearance'
import {
  COLOR_MODE_OPTIONS,
  NEUTRAL_OPTIONS,
  PRIMARY_OPTIONS,
  saveErrorToast
} from './appearance-options'

describe('appearance options', () => {
  it('offers exactly System, Light and Dark, in that order', () => {
    expect(COLOR_MODE_OPTIONS.map(o => o.label)).toEqual(['System', 'Light', 'Dark'])
    expect(COLOR_MODE_OPTIONS.map(o => o.value).toSorted()).toEqual([...COLOR_MODES].toSorted())
  })

  it('builds primary options only from the allow-list with capitalized labels', () => {
    expect(PRIMARY_OPTIONS.map(o => o.value)).toEqual([...PRIMARY_COLORS])
    expect(PRIMARY_OPTIONS.find(o => o.value === 'emerald')?.label).toBe('Emerald')
  })

  it('builds neutral options only from the allow-list with capitalized labels', () => {
    expect(NEUTRAL_OPTIONS.map(o => o.value)).toEqual([...NEUTRAL_COLORS])
    expect(NEUTRAL_OPTIONS.find(o => o.value === 'slate')?.label).toBe('Slate')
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
