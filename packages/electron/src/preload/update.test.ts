import { describe, expect, it, vi } from 'vitest'
import { UPDATE_CHANNEL } from '../main/update-check'
import { UPDATE_CHANGED_CHANNEL, createOnUpdate, toUpdateState } from './update'

type Listener = (event: unknown, ...args: unknown[]) => void

describe('toUpdateState', () => {
  it('keeps the states the host sends, field by field', () => {
    expect(toUpdateState({ status: 'idle' })).toEqual({ status: 'idle' })
    expect(toUpdateState({ status: 'checking', extra: 1 })).toEqual({ status: 'checking' })
    expect(toUpdateState({ status: 'up-to-date', checkedAt: 5 })).toEqual({
      status: 'up-to-date',
      checkedAt: 5
    })
    expect(toUpdateState({ status: 'error', checkedAt: 5 })).toEqual({
      status: 'error',
      checkedAt: 5
    })
    expect(toUpdateState({ status: 'available', version: '1.3.0', checkedAt: 5 })).toEqual({
      status: 'available',
      version: '1.3.0',
      checkedAt: 5
    })
  })

  it('drops anything else', () => {
    for (const value of [
      undefined,
      'available',
      { status: 'available', version: '<img src=x>', checkedAt: 5 },
      { status: 'available', checkedAt: 5 },
      { status: 'up-to-date' },
      { status: 'installing' }
    ]) {
      expect(toUpdateState(value)).toBeUndefined()
    }
  })
})

describe('createOnUpdate', () => {
  it('uses the channel the host sends on', () => {
    expect(UPDATE_CHANGED_CHANNEL).toBe(UPDATE_CHANNEL)
  })

  it('hands each valid state to every listener until it unsubscribes, without the raw event', () => {
    const listeners: Listener[] = []
    const onUpdate = createOnUpdate({
      on: (channel, listener) => {
        expect(channel).toBe(UPDATE_CHANNEL)
        listeners.push(listener)
      }
    })
    const send = (value: unknown): void =>
      listeners.forEach((listener) => listener({ sender: 'raw' }, value))
    const listener = vi.fn()
    const unsubscribe = onUpdate(listener)

    send({ status: 'checking' })
    send({ status: 'bogus' })
    unsubscribe()
    send({ status: 'idle' })

    expect(listener.mock.calls).toEqual([[{ status: 'checking' }]])
  })
})
