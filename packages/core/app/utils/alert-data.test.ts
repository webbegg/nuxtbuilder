import { describe, expect, it, vi } from 'vitest'
import { watchAlertData } from './alert-data'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function setup(read: () => Promise<unknown>) {
  let push: ((data: unknown) => void) | undefined
  const unsubscribe = vi.fn()
  const onData = vi.fn()
  const onError = vi.fn()
  const stop = watchAlertData({
    read,
    subscribe: (listener) => {
      push = listener
      return unsubscribe
    },
    onData,
    onError
  })
  return { push: (data: unknown) => push?.(data), unsubscribe, onData, onError, stop }
}

describe('watchAlertData', () => {
  it('shows the data read through the plugin channel', async () => {
    const { onData } = setup(async () => ({ meetings: ['a'] }))
    await vi.waitFor(() => expect(onData).toHaveBeenCalledWith({ meetings: ['a'] }))
  })

  it('then shows every data the host sends', async () => {
    const { onData, push } = setup(async () => ({ n: 1 }))
    await vi.waitFor(() => expect(onData).toHaveBeenCalledOnce())
    push({ n: 2 })
    push({ n: 3 })
    expect(onData.mock.calls).toEqual([[{ n: 1 }], [{ n: 2 }], [{ n: 3 }]])
  })

  it('keeps data the host sent while the first read was pending over that older read', async () => {
    const read = deferred<unknown>()
    const { onData, push } = setup(() => read.promise)
    push({ n: 2 })
    read.resolve({ n: 1 })
    await read.promise
    await Promise.resolve()
    expect(onData.mock.calls).toEqual([[{ n: 2 }]])
  })

  it('reports a failing read', async () => {
    const failure = new Error('Channel not allowed')
    const { onData, onError } = setup(async () => {
      throw failure
    })
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(failure))
    expect(onData).not.toHaveBeenCalled()
  })

  it('ignores a failing first read once the host sent data', async () => {
    const read = deferred<unknown>()
    const { onData, onError, push } = setup(() => read.promise)
    push({ n: 2 })
    read.reject(new Error('stale'))
    await read.promise.catch(() => {})
    await Promise.resolve()
    expect(onError).not.toHaveBeenCalled()
    expect(onData.mock.calls).toEqual([[{ n: 2 }]])
  })

  it('stops listening and ignores a pending read once stopped', async () => {
    const read = deferred<unknown>()
    const { onData, unsubscribe, stop } = setup(() => read.promise)
    stop()
    read.resolve({ n: 1 })
    await read.promise
    await Promise.resolve()
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(onData).not.toHaveBeenCalled()
  })
})
