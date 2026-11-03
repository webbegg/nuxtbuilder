import { describe, expect, it } from 'vitest'
import { NAVIGATION_ITEMS } from './navigation'

describe('navigation model', () => {
  it('lists exactly Home and Settings, in that order', () => {
    expect(NAVIGATION_ITEMS.map(item => item.label)).toEqual(['Home', 'Settings'])
  })

  it('routes Home to /', () => {
    expect(NAVIGATION_ITEMS[0].to).toBe('/')
  })

  it('lists the General and Appearance settings pages under Settings, open by default', () => {
    const settings = NAVIGATION_ITEMS[1]
    expect(settings.defaultOpen).toBe(true)
    expect(settings.children.map(item => [item.label, item.to])).toEqual([
      ['General', '/settings/general'],
      ['Appearance', '/settings/appearance']
    ])
  })

  it('gives every entry an icon', () => {
    expect(NAVIGATION_ITEMS.map(item => item.icon)).toEqual(['i-lucide-house', 'i-lucide-settings'])
  })
})
