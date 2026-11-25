import { describe, expect, it, vi } from 'vitest'
import { MENU_ACTION_CHANNEL, MENU_ACTIONS } from '../main/app-menu'
import {
  MENU_ACTION_CHANNEL as PRELOAD_CHANNEL,
  PRELOAD_MENU_ACTIONS,
  createOnMenuAction
} from './menu-action'

type Listener = (event: unknown, ...args: unknown[]) => void

function fakeIpc(): {
  ipc: { on: (channel: string, listener: Listener) => void }
  send: (...args: unknown[]) => void
} {
  const listeners: Listener[] = []
  return {
    ipc: {
      on: vi.fn((channel: string, listener: Listener) => {
        expect(channel).toBe(MENU_ACTION_CHANNEL)
        listeners.push(listener)
      })
    },
    send: (...args) => listeners.forEach((listener) => listener({ sender: 'raw' }, ...args))
  }
}

describe('createOnMenuAction', () => {
  it('uses the channel and actions the host sends', () => {
    expect(PRELOAD_CHANNEL).toBe(MENU_ACTION_CHANNEL)
    expect([...PRELOAD_MENU_ACTIONS]).toEqual([...MENU_ACTIONS])
  })

  it('calls the listener with each menu action, never with the raw IPC event', () => {
    const { ipc, send } = fakeIpc()
    const onMenuAction = createOnMenuAction(ipc)
    const listener = vi.fn()
    onMenuAction(listener)
    send('open-settings')
    expect(listener).toHaveBeenCalledExactlyOnceWith('open-settings')
  })

  it('drops anything that is not a known action', () => {
    const { ipc, send } = fakeIpc()
    const listener = vi.fn()
    createOnMenuAction(ipc)(listener)
    send('rm -rf')
    send({ action: 'open-settings' })
    expect(listener).not.toHaveBeenCalled()
  })

  it('keeps the actions sent before the page subscribed, for its first listener only', () => {
    // Settings… on a window that is still loading: the action arrives before the app mounts.
    const { ipc, send } = fakeIpc()
    const onMenuAction = createOnMenuAction(ipc)
    send('open-settings')
    const first = vi.fn()
    const second = vi.fn()
    onMenuAction(first)
    onMenuAction(second)
    expect(first).toHaveBeenCalledExactlyOnceWith('open-settings')
    expect(second).not.toHaveBeenCalled()
  })

  it('stops calling a listener once it unsubscribes', () => {
    const { ipc, send } = fakeIpc()
    const listener = vi.fn()
    const off = createOnMenuAction(ipc)(listener)
    off()
    send('open-settings')
    expect(listener).not.toHaveBeenCalled()
  })
})
