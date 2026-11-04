import { describe, expect, it, vi, type Mock } from 'vitest'
import { createPluginPush, type PushTargetLike } from './plugin-push'

const ORIGIN = 'http://127.0.0.1:4000'

function page(
  url: string,
  destroyed = false
): PushTargetLike & { send: Mock<PushTargetLike['send']> } {
  return { isDestroyed: () => destroyed, getURL: () => url, send: vi.fn<PushTargetLike['send']>() }
}

describe('createPluginPush', () => {
  it.each([`${ORIGIN}/chat`, `${ORIGIN}/chat/`, `${ORIGIN}/chat/alert?x=1#top`])(
    'sends the push to a window showing the plugin page %s',
    (url) => {
      const target = page(url)
      createPluginPush({ origin: ORIGIN, targets: () => [target] }).forPlugin('chat')(
        'plugin:chat:event',
        { n: 1 }
      )
      expect(target.send).toHaveBeenCalledExactlyOnceWith('plugin:chat:event', { n: 1 })
    }
  )

  it('sends the push to every window showing one of the plugin pages, and to no other', () => {
    const main = page(`${ORIGIN}/chat`)
    const alert = page(`${ORIGIN}/chat/alert`)
    const other = page(`${ORIGIN}/notes`)
    createPluginPush({ origin: ORIGIN, targets: () => [main, other, alert] }).forPlugin('chat')(
      'plugin:chat:event',
      'hi'
    )
    expect(main.send).toHaveBeenCalledExactlyOnceWith('plugin:chat:event', 'hi')
    expect(alert.send).toHaveBeenCalledExactlyOnceWith('plugin:chat:event', 'hi')
    expect(other.send).not.toHaveBeenCalled()
  })

  it.each([
    ['a page of another plugin', `${ORIGIN}/notes`],
    ['a page whose path only starts with the id', `${ORIGIN}/chat-extra`],
    ['the app home', `${ORIGIN}/`],
    ['the settings page', `${ORIGIN}/settings`],
    ['the plugin path on another origin', 'http://127.0.0.1:5000/chat'],
    ['the plugin path on a remote site', 'https://example.com/chat'],
    ['a blank page', 'about:blank'],
    ['a page with no URL yet', ''],
    ['a file URL', 'file:///chat']
  ])('never sends the push to %s', (_name, url) => {
    const target = page(url)
    createPluginPush({ origin: ORIGIN, targets: () => [target] }).forPlugin('chat')(
      'plugin:chat:event',
      {}
    )
    expect(target.send).not.toHaveBeenCalled()
  })

  it('skips a window whose page is destroyed', () => {
    const target = page(`${ORIGIN}/chat`, true)
    createPluginPush({ origin: ORIGIN, targets: () => [target] }).forPlugin('chat')(
      'plugin:chat:event',
      {}
    )
    expect(target.send).not.toHaveBeenCalled()
  })

  it('looks the windows up on each push, so a page opened later receives later pushes', () => {
    const targets: PushTargetLike[] = []
    const push = createPluginPush({ origin: ORIGIN, targets: () => targets }).forPlugin('chat')
    push('plugin:chat:event', 1)
    const late = page(`${ORIGIN}/chat`)
    targets.push(late)
    push('plugin:chat:event', 2)
    expect(late.send).toHaveBeenCalledExactlyOnceWith('plugin:chat:event', 2)
  })

  it('does nothing when no window shows a page of the plugin', () => {
    const push = createPluginPush({ origin: ORIGIN, targets: () => [] }).forPlugin('chat')
    expect(() => push('plugin:chat:event', {})).not.toThrow()
  })
})
