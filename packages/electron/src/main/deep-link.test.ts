import { describe, expect, it } from 'vitest'
import { deepLinksIn, parseDeepLink } from './deep-link'

describe('parseDeepLink', () => {
  it('opens a page by its path', () => {
    expect(parseDeepLink('notes://ai-chat', 'notes')).toEqual({ kind: 'page', path: '/ai-chat' })
    expect(parseDeepLink('notes://ai-chat/history', 'notes')).toEqual({
      kind: 'page',
      path: '/ai-chat/history'
    })
    expect(parseDeepLink('notes://', 'notes')).toEqual({ kind: 'page', path: '/' })
    expect(parseDeepLink('notes:///', 'notes')).toEqual({ kind: 'page', path: '/' })
  })

  it('opens Settings, at a section when one is named', () => {
    expect(parseDeepLink('notes://settings', 'notes')).toEqual({ kind: 'settings' })
    expect(parseDeepLink('notes://settings/', 'notes')).toEqual({ kind: 'settings' })
    expect(parseDeepLink('notes://settings/appearance', 'notes')).toEqual({
      kind: 'settings',
      section: 'appearance'
    })
  })

  it('opens Settings whatever the case of the link', () => {
    expect(parseDeepLink('notes://Settings', 'notes')).toEqual({ kind: 'settings' })
    expect(parseDeepLink('notes://SETTINGS/Appearance', 'notes')).toEqual({
      kind: 'settings',
      section: 'appearance'
    })
  })

  it('accepts the scheme in any case, as URLs do', () => {
    expect(parseDeepLink('NOTES://ai-chat', 'notes')).toEqual({ kind: 'page', path: '/ai-chat' })
  })

  // A page must not act on what a link carries: anyone can make the user open one.
  it('drops the query and the fragment', () => {
    expect(parseDeepLink('notes://ai-chat?delete=all#x', 'notes')).toEqual({
      kind: 'page',
      path: '/ai-chat'
    })
  })

  it('refuses another scheme', () => {
    for (const url of [
      'https://ai-chat',
      'notesx://ai-chat',
      'file:///etc/hosts',
      'javascript:alert(1)'
    ]) {
      expect(parseDeepLink(url, 'notes')).toBeUndefined()
    }
  })

  it('refuses a path that is not plain segments', () => {
    for (const url of [
      'notes://ai-chat/../settings',
      'notes://ai-chat/./x',
      'notes://ai-chat/%2e%2e/x',
      'notes://ai-chat/%2Fx',
      'notes://ai-chat//x',
      'notes://ai-chat\\x',
      'notes://ai chat',
      'notes://ai-chat/é',
      'notes://user:pass@ai-chat',
      'notes://ai-chat:8080',
      'notes://settings/appearance/more',
      'notes:ai-chat',
      'not a url'
    ]) {
      expect(parseDeepLink(url, 'notes'), url).toBeUndefined()
    }
  })

  it('refuses a link too long to be one the app made', () => {
    expect(parseDeepLink(`notes://${'a'.repeat(2048)}`, 'notes')).toBeUndefined()
  })
})

describe('deepLinksIn', () => {
  it("finds the app's links among a launch's arguments, in order", () => {
    const argv = [
      '/Applications/Notes.app/Contents/MacOS/Notes',
      '--flag',
      'notes://a',
      'https://x',
      'notes://b'
    ]
    expect(deepLinksIn(argv, 'notes')).toEqual([
      { kind: 'page', path: '/a' },
      { kind: 'page', path: '/b' }
    ])
  })

  it('finds none in missing arguments', () => {
    expect(deepLinksIn(undefined, 'notes')).toEqual([])
  })
})
