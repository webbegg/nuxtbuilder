import { describe, expect, it, vi } from 'vitest'
import { ALERT_DATA_CHANNEL } from '../main/alert-window'
import { createOnAlertData, type IpcRendererLike } from './alert-data'

function fakeIpcRenderer(): {
  ipcRenderer: IpcRendererLike
  emit: (channel: string, ...args: unknown[]) => void
  count: (channel: string) => number
} {
  const listeners = new Map<string, Set<(event: unknown, ...args: unknown[]) => void>>()
  const ipcRenderer: IpcRendererLike = {
    on: (channel, listener) => {
      listeners.set(channel, (listeners.get(channel) ?? new Set()).add(listener))
    },
    removeListener: (channel, listener) => {
      listeners.get(channel)?.delete(listener)
    }
  }
  const emit = (channel: string, ...args: unknown[]): void =>
    listeners.get(channel)?.forEach((listener) => listener({ sender: 'raw ipc event' }, ...args))
  return { ipcRenderer, emit, count: (channel: string) => listeners.get(channel)?.size ?? 0 }
}

describe('onAlertData', () => {
  it('passes the data the host sends to the alert page, never the raw IPC event', () => {
    const { ipcRenderer, emit } = fakeIpcRenderer()
    const listener = vi.fn()
    createOnAlertData(ipcRenderer)(listener)
    emit(ALERT_DATA_CHANNEL, { meetings: [] })
    expect(listener).toHaveBeenCalledExactlyOnceWith({ meetings: [] })
  })

  it('listens on the channel the host sends alert data on only', () => {
    const { ipcRenderer, emit } = fakeIpcRenderer()
    const listener = vi.fn()
    createOnAlertData(ipcRenderer)(listener)
    emit('plugin:other:event', { meetings: [] })
    expect(listener).not.toHaveBeenCalled()
  })

  it('stops listening once unsubscribed', () => {
    const { ipcRenderer, emit, count } = fakeIpcRenderer()
    const listener = vi.fn()
    const unsubscribe = createOnAlertData(ipcRenderer)(listener)
    unsubscribe()
    emit(ALERT_DATA_CHANNEL, {})
    expect(listener).not.toHaveBeenCalled()
    expect(count(ALERT_DATA_CHANNEL)).toBe(0)
  })
})
