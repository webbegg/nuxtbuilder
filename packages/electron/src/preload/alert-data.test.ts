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

  it('stops calling a listener once it unsubscribed', () => {
    const { ipcRenderer, emit } = fakeIpcRenderer()
    const listener = vi.fn()
    const unsubscribe = createOnAlertData(ipcRenderer)(listener)
    unsubscribe()
    emit(ALERT_DATA_CHANNEL, {})
    expect(listener).not.toHaveBeenCalled()
  })

  it('hands a page that subscribes late the last data the host sent before', () => {
    const { ipcRenderer, emit } = fakeIpcRenderer()
    const onAlertData = createOnAlertData(ipcRenderer)
    emit(ALERT_DATA_CHANNEL, { n: 1 })
    emit(ALERT_DATA_CHANNEL, { n: 2 })
    const listener = vi.fn()
    onAlertData(listener)
    expect(listener).toHaveBeenCalledExactlyOnceWith({ n: 2 })
    emit(ALERT_DATA_CHANNEL, { n: 3 })
    expect(listener).toHaveBeenLastCalledWith({ n: 3 })
  })

  it('listens on the channel once, however many listeners subscribe', () => {
    const { ipcRenderer, count } = fakeIpcRenderer()
    const onAlertData = createOnAlertData(ipcRenderer)
    onAlertData(vi.fn())
    onAlertData(vi.fn())
    expect(count(ALERT_DATA_CHANNEL)).toBe(1)
  })
})
