import { describe, expect, it } from 'vitest'
import { isPluginPagePath as fromMain, pluginPagePrefix } from './main'
import { isPluginPagePath as fromShared } from './shared'

describe('pluginPagePrefix', () => {
  it('is the plugin id between slashes', () => {
    expect(pluginPagePrefix('my-notes')).toBe('/my-notes/')
  })
})

describe.each([
  ['@nuxtbuilder/kit/main', fromMain],
  ['@nuxtbuilder/kit/shared', fromShared]
])('isPluginPagePath from %s', (_entry, isPluginPagePath) => {
  it('accepts the plugin root page and the pages below it', () => {
    expect(isPluginPagePath('my-notes', '/my-notes')).toBe(true)
    expect(isPluginPagePath('my-notes', '/my-notes/')).toBe(true)
    expect(isPluginPagePath('my-notes', '/my-notes/alert')).toBe(true)
  })

  it('refuses other plugins and paths that only share the start of the id', () => {
    expect(isPluginPagePath('my-notes', '/other/alert')).toBe(false)
    expect(isPluginPagePath('my-notes', '/my-notes-extra')).toBe(false)
    expect(isPluginPagePath('my-notes', '/')).toBe(false)
  })
})
