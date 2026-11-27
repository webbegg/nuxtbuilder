import { describe, expect, it, vi, type Mock } from 'vitest'
import { createPluginPush, type PushTargetLike } from './plugin-push'

const ORIGIN = 'http://127.0.0.1:4000'

let nextId = 1
function page(
  url: string,
  destroyed = false,
  id = nextId++
): PushTargetLike & { send: Mock<PushTargetLike['send']> } {
  return {
    id,
    isDestroyed: () => destroyed,
    getURL: () => url,
    send: vi.fn<PushTargetLike['send']>()
  }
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

  it('still reaches the other windows when one cannot be sent to, then throws its error', () => {
    const failing = page(`${ORIGIN}/chat`)
    failing.send.mockImplementation(() => {
      throw new Error('Object has been destroyed')
    })
    const after = page(`${ORIGIN}/chat/alert`)
    const push = createPluginPush({ origin: ORIGIN, targets: () => [failing, after] }).forPlugin(
      'chat'
    )
    expect(() => push('plugin:chat:event', 1)).toThrow('Object has been destroyed')
    expect(after.send).toHaveBeenCalledExactlyOnceWith('plugin:chat:event', 1)
  })

  it('still reaches the other windows when one cannot even say its page', () => {
    const gone = page(`${ORIGIN}/chat`)
    gone.getURL = () => {
      throw new Error('Object has been destroyed')
    }
    const after = page(`${ORIGIN}/chat/alert`)
    const push = createPluginPush({ origin: ORIGIN, targets: () => [gone, after] }).forPlugin(
      'chat'
    )
    expect(() => push('plugin:chat:event', 1)).toThrow('Object has been destroyed')
    expect(after.send).toHaveBeenCalledExactlyOnceWith('plugin:chat:event', 1)
  })

  it('does nothing when no window shows a page of the plugin', () => {
    const push = createPluginPush({ origin: ORIGIN, targets: () => [] }).forPlugin('chat')
    expect(() => push('plugin:chat:event', {})).not.toThrow()
  })
})

// The app's own main code (`desktop.main`, ADR 0013) runs as "app": its pushes reach every page of
// the app that is not a plugin's, in any window.
describe("createPluginPush, for the app's own main code", () => {
  const withApp = (targets: PushTargetLike[]): ReturnType<typeof createPluginPush> =>
    createPluginPush({ origin: ORIGIN, targets: () => targets, plugins: ['chat', 'notes'] })

  it.each([
    `${ORIGIN}/`,
    `${ORIGIN}/dashboard`,
    `${ORIGIN}/settings`,
    `${ORIGIN}/chat-extra`,
    `${ORIGIN}/app/x`
  ])('sends its pushes to the app page %s', (url) => {
    const target = page(url)
    withApp([target]).forPlugin('app')('plugin:app:changed', 1)
    expect(target.send).toHaveBeenCalledExactlyOnceWith('plugin:app:changed', 1)
  })

  // Routes match any case, so /Chat is the chat plugin's page too.
  it.each([
    `${ORIGIN}/chat`,
    `${ORIGIN}/notes/alert`,
    `${ORIGIN}/Chat`,
    `${ORIGIN}/NOTES/x`,
    `${ORIGIN}/chat/`,
    `${ORIGIN}/chat?x=1`,
    `${ORIGIN}/chat#a`,
    'http://127.0.0.1:5000/',
    'about:blank',
    ''
  ])("never sends them to a plugin's page or off the origin: %s", (url) => {
    const target = page(url)
    withApp([target]).forPlugin('app')('plugin:app:changed', 1)
    expect(target.send).not.toHaveBeenCalled()
  })

  it("leaves plugins' pushes scoped to their own pages", () => {
    const home = page(`${ORIGIN}/`)
    withApp([home]).forPlugin('notes')('plugin:notes:changed', 1)
    expect(home.send).not.toHaveBeenCalled()
  })

  // `shell.mjs` is generated, but a damaged one must not widen the app's reach.
  it.each([
    ['a string', 'chat'],
    ['a list with a non-string', ['chat', 42]],
    ['a list with an id not in kebab-case', ['Chat']],
    ['a list with an empty id', ['chat', '']],
    ['an object', { chat: true }]
  ])('reaches only /app pages when the plugins are %s', (_name, plugins) => {
    const home = page(`${ORIGIN}/`)
    const chat = page(`${ORIGIN}/chat`)
    const own = page(`${ORIGIN}/app`)
    createPluginPush({
      origin: ORIGIN,
      targets: () => [home, chat, own],
      plugins: plugins as unknown as string[]
    }).forPlugin('app')('plugin:app:changed', 1)
    expect(home.send).not.toHaveBeenCalled()
    expect(chat.send).not.toHaveBeenCalled()
    expect(own.send).toHaveBeenCalledOnce()
  })

  it('reaches only /app pages when the plugins are unknown (an older shell.mjs)', () => {
    const home = page(`${ORIGIN}/`)
    const own = page(`${ORIGIN}/app`)
    createPluginPush({ origin: ORIGIN, targets: () => [home, own] }).forPlugin('app')(
      'plugin:app:changed',
      1
    )
    expect(home.send).not.toHaveBeenCalled()
    expect(own.send).toHaveBeenCalledOnce()
  })
})

// The shell shows the assistant panel beside every page of the main window, so the plugin that
// fills it gets its pushes there whatever the page.
describe('createPluginPush, for the plugin that owns the assistant panel', () => {
  const withPanel = (
    main: PushTargetLike | undefined,
    targets: PushTargetLike[]
  ): ReturnType<typeof createPluginPush> =>
    createPluginPush({
      origin: ORIGIN,
      targets: () => targets,
      assistantPanel: { pluginId: 'chat', mainWindow: () => main }
    })

  it.each([`${ORIGIN}/`, `${ORIGIN}/notes`, `${ORIGIN}/settings`, `${ORIGIN}/chat-extra`])(
    'sends its pushes to the main window on %s',
    (url) => {
      const main = page(url)
      withPanel(main, [main]).forPlugin('chat')('plugin:chat:event', 1)
      expect(main.send).toHaveBeenCalledExactlyOnceWith('plugin:chat:event', 1)
    }
  )

  // Electron may hand out another wrapper for the same page: what counts is the page's id.
  it('knows the main window by its id, not by the object', () => {
    const main = page(`${ORIGIN}/notes`)
    const sameMain = { ...page('ignored', false, main.id), getURL: main.getURL }
    const other = page(`${ORIGIN}/notes`)
    withPanel(sameMain, [main, other]).forPlugin('chat')('plugin:chat:event', 1)
    expect(main.send).toHaveBeenCalledOnce()
    expect(other.send).not.toHaveBeenCalled()
  })

  it('sends once to the main window showing its own page', () => {
    const main = page(`${ORIGIN}/chat`)
    withPanel(main, [main]).forPlugin('chat')('plugin:chat:event', 1)
    expect(main.send).toHaveBeenCalledOnce()
  })

  it('reaches other windows only on its own pages, as before', () => {
    const main = page(`${ORIGIN}/notes`)
    const ownAlert = page(`${ORIGIN}/chat/alert`)
    const otherAlert = page(`${ORIGIN}/notes/alert`)
    withPanel(main, [main, ownAlert, otherAlert]).forPlugin('chat')('plugin:chat:event', 1)
    expect(main.send).toHaveBeenCalledOnce()
    expect(ownAlert.send).toHaveBeenCalledOnce()
    expect(otherAlert.send).not.toHaveBeenCalled()
  })

  it("leaves the other plugins' pushes to their own pages", () => {
    const main = page(`${ORIGIN}/chat`)
    withPanel(main, [main]).forPlugin('notes')('plugin:notes:event', 1)
    expect(main.send).not.toHaveBeenCalled()
  })

  it.each([
    ['another origin', 'http://127.0.0.1:5000/'],
    ['a remote site', 'https://example.com/notes'],
    ['a blank page', 'about:blank'],
    ['no URL yet', ''],
    ['a file URL', 'file:///notes'],
    // Its origin reads as the app's, but it is not a page the app serves.
    ['a blob URL of the origin', `blob:${ORIGIN}/0b6c2f`]
  ])('never sends to the main window showing %s', (_name, url) => {
    const main = page(url)
    withPanel(main, [main]).forPlugin('chat')('plugin:chat:event', 1)
    expect(main.send).not.toHaveBeenCalled()
  })

  it('skips a destroyed main window, and does nothing without one', () => {
    const main = page(`${ORIGIN}/notes`, true)
    withPanel(main, [main]).forPlugin('chat')('plugin:chat:event', 1)
    expect(main.send).not.toHaveBeenCalled()
    expect(() => withPanel(undefined, []).forPlugin('chat')('plugin:chat:event', 1)).not.toThrow()
  })
})
