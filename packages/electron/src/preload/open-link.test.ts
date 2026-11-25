import { describe, expect, it, vi } from 'vitest'
import { DEEP_LINK_CHANNEL } from '../main/deep-link'
import { OPEN_LINK_CHANNEL, createOnOpenLink } from './open-link'

type Listener = (event: unknown, ...args: unknown[]) => void

function fakeIpc(): {
  ipc: { on: (channel: string, listener: Listener) => void }
  send: (...args: unknown[]) => void
} {
  const listeners: Listener[] = []
  return {
    ipc: {
      on: vi.fn((channel: string, listener: Listener) => {
        expect(channel).toBe(DEEP_LINK_CHANNEL)
        listeners.push(listener)
      })
    },
    send: (...args) => listeners.forEach((listener) => listener({ sender: 'raw' }, ...args))
  }
}

describe('createOnOpenLink', () => {
  it('uses the channel the host sends on', () => {
    expect(OPEN_LINK_CHANNEL).toBe(DEEP_LINK_CHANNEL)
  })

  it('hands each link to the page, without the raw IPC event', () => {
    const { ipc, send } = fakeIpc()
    const listener = vi.fn()
    createOnOpenLink(ipc)(listener)

    send({ kind: 'page', path: '/ai-chat' })
    send({ kind: 'settings', section: 'appearance' })
    send({ kind: 'settings' })

    expect(listener.mock.calls).toEqual([
      [{ kind: 'page', path: '/ai-chat' }],
      [{ kind: 'settings', section: 'appearance' }],
      [{ kind: 'settings' }]
    ])
  })

  it('keeps the last link that arrives before the page listens, for its first listener', () => {
    const { ipc, send } = fakeIpc()
    const onOpenLink = createOnOpenLink(ipc)
    send({ kind: 'page', path: '/hello' })
    send({ kind: 'page', path: '/planner' })

    const first = vi.fn()
    const second = vi.fn()
    onOpenLink(first)
    onOpenLink(second)

    expect(first.mock.calls).toEqual([[{ kind: 'page', path: '/planner' }]])
    expect(second).not.toHaveBeenCalled()
  })

  it('drops anything but a link the host makes, and extra fields', () => {
    const { ipc, send } = fakeIpc()
    const listener = vi.fn()
    createOnOpenLink(ipc)(listener)

    for (const value of [
      undefined,
      'notes://ai-chat',
      { kind: 'page', path: 'ai-chat' },
      { kind: 'page', path: '/ai-chat/../x' },
      { kind: 'page', path: '//evil.example' },
      { kind: 'page', path: '/a?b' },
      { kind: 'settings', section: '../x' },
      { kind: 'run', path: '/a' }
    ]) {
      send(value)
    }
    send({ kind: 'page', path: '/a', extra: 'dropped' })

    expect(listener.mock.calls).toEqual([[{ kind: 'page', path: '/a' }]])
  })

  it('stops calling a listener once it unsubscribed', () => {
    const { ipc, send } = fakeIpc()
    const listener = vi.fn()
    const unsubscribe = createOnOpenLink(ipc)(listener)
    unsubscribe()
    send({ kind: 'page', path: '/a' })
    expect(listener).not.toHaveBeenCalled()
  })
})
