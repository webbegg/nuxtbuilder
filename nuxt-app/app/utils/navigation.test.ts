import { describe, expect, it } from 'vitest'
import { NAVIGATION_ITEMS } from './navigation'

describe('navigation model', () => {
  it('lists exactly Home and Settings, in that order', () => {
    expect(NAVIGATION_ITEMS.map(item => item.label)).toEqual(['Home', 'Settings'])
  })

  it('routes Home to / and Settings to the appearance page', () => {
    expect(NAVIGATION_ITEMS.map(item => item.to)).toEqual(['/', '/settings/appearance'])
  })

  it('gives every entry an icon', () => {
    expect(NAVIGATION_ITEMS.map(item => item.icon)).toEqual(['i-lucide-house', 'i-lucide-settings'])
  })
})
