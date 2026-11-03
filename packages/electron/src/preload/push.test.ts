import { describe, expect, it, vi } from 'vitest'
import { createOnPush, type IpcRendererLike, type OnPush } from './push'

const CHANNELS = ['plugin:chat:event', 'plugin:chat:ask', 'plugin:notes:event'] as const

type IpcListener = (event: unknown, ...args: unknown[]) => void

function fakeIpcRenderer(): {
  ipcRenderer: IpcRendererLike
  emit: (channel: string, ...args: unknown[]) => void
  count: () => number
} {
  const listeners = new Map<string, Set<IpcListener>>()
  const ipcRenderer: IpcRendererLike = {
    on: (channel, listener) => {
      listeners.set(channel, (listeners.get(channel) ?? new Set()).add(listener))
    },
    removeListener: (channel, listener) => {
      listeners.get(channel)?.delete(listener)
    }
  }
  const emit = (channel: string, ...args: unknown[]): void =>
    [...(listeners.get(channel) ?? [])].forEach((listener) =>
      listener({ sender: 'raw ipc event' }, ...args)
    )
  const count = (): number => [...listeners.values()].reduce((sum, set) => sum + set.size, 0)
  return { ipcRenderer, emit, count }
}

/** `onPush` on a page whose path is `path` (changed through `navigate`). */
function onPushAt(path: string): ReturnType<typeof fakeIpcRenderer> & {
  onPush: OnPush
  navigate: (to: string) => void
} {
  const fake = fakeIpcRenderer()
  let current = path
  const onPush = createOnPush(CHANNELS, fake.ipcRenderer, () => current)
  return { ...fake, onPush, navigate: (to: string) => void (current = to) }
}

describe('onPush', () => {
  it("passes the data pushed on a declared channel of the page's plugin, never the raw IPC event", () => {
    const { onPush, emit } = onPushAt('/chat')
    const listener = vi.fn()
    onPush('plugin:chat:event', listener)
    emit('plugin:chat:event', { delta: 'Hi' })
    expect(listener).toHaveBeenCalledExactlyOnceWith({ delta: 'Hi' })
  })

  it('only calls a listener for the channel it subscribed to', () => {
    const { onPush, emit } = onPushAt('/chat/history')
    const listener = vi.fn()
    onPush('plugin:chat:event', listener)
    emit('plugin:chat:ask', 1)
    expect(listener).not.toHaveBeenCalled()
  })

  it('stops calling a listener once it unsubscribed, and removes its IPC listener', () => {
    const { onPush, emit, count } = onPushAt('/chat')
    const listener = vi.fn()
    const unsubscribe = onPush('plugin:chat:event', listener)
    emit('plugin:chat:event', 1)
    unsubscribe()
    emit('plugin:chat:event', 2)
    expect(listener).toHaveBeenCalledExactlyOnceWith(1)
    expect(count()).toBe(0)
  })

  it('never hands the page what ipcRenderer returns, which is ipcRenderer itself', () => {
    const ipcRenderer = {
      on: vi.fn(() => ipcRenderer),
      removeListener: vi.fn(() => ipcRenderer)
    }
    const onPush = createOnPush(CHANNELS, ipcRenderer, () => '/chat')
    const unsubscribe = onPush('plugin:chat:event', vi.fn())
    expect(unsubscribe).toBeTypeOf('function')
    expect(unsubscribe()).toBeUndefined()
    expect(ipcRenderer.removeListener).toHaveBeenCalledOnce()
  })

  it('unsubscribes each subscription of the same listener on its own, and twice is harmless', () => {
    const { onPush, emit } = onPushAt('/chat')
    const listener = vi.fn()
    const first = onPush('plugin:chat:event', listener)
    onPush('plugin:chat:event', listener)
    first()
    first()
    emit('plugin:chat:event', 'x')
    expect(listener).toHaveBeenCalledExactlyOnceWith('x')
  })

  it.each([
    'desktop:alert-data',
    'desktop:set-appearance',
    'plugin:chat:undeclared',
    'plugin:chat:event ',
    'PLUGIN:CHAT:EVENT',
    '__proto__'
  ])('refuses to subscribe to %j, which no plugin declared, without listening', (channel) => {
    const { onPush, count } = onPushAt('/chat')
    expect(() => onPush(channel, vi.fn())).toThrow(`Channel not allowed: ${channel}`)
    expect(count()).toBe(0)
  })

  it.each([42, null, undefined, { channel: 'plugin:chat:event' }])(
    'refuses a channel that is not a string (%j)',
    (channel) => {
      const { onPush, count } = onPushAt('/chat')
      expect(() => onPush(channel as unknown as string, vi.fn())).toThrow('Channel not allowed')
      expect(count()).toBe(0)
    }
  )

  it.each(['/notes', '/', '/settings', '/chat-extra'])(
    'refuses a channel of a plugin that does not own the page %s, even though it is declared',
    (path) => {
      const { onPush, count } = onPushAt(path)
      expect(() => onPush('plugin:chat:event', vi.fn())).toThrow(
        `Channel not allowed on this page: plugin:chat:event`
      )
      expect(count()).toBe(0)
    }
  )

  it('refuses a listener that is not a function', () => {
    const { onPush, count } = onPushAt('/chat')
    expect(() => onPush('plugin:chat:event', 'nope' as unknown as () => void)).toThrow(
      'The push listener must be a function.'
    )
    expect(count()).toBe(0)
  })

  it("drops a push that arrives once the page shows another plugin's page", () => {
    const { onPush, emit, navigate } = onPushAt('/chat')
    const listener = vi.fn()
    onPush('plugin:chat:event', listener)
    navigate('/notes')
    emit('plugin:chat:event', 'late')
    navigate('/chat/again')
    emit('plugin:chat:event', 'back')
    expect(listener).toHaveBeenCalledExactlyOnceWith('back')
  })

  it('snapshots the declared channels, so later changes to the input do not widen them', () => {
    const list = ['plugin:chat:event']
    const { ipcRenderer } = fakeIpcRenderer()
    const onPush = createOnPush(list, ipcRenderer, () => '/chat')
    list.push('plugin:chat:other')
    expect(() => onPush('plugin:chat:other', vi.fn())).toThrow('Channel not allowed')
  })
})
