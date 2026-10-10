import { describe, expect, it, vi } from 'vitest'
import { createGuardedInvoke } from './channel-allowlist'

const ALLOWED = ['plugin:hello:ping', 'plugin:hello:echo'] as const

describe('createGuardedInvoke', () => {
  it('forwards an allowed channel and its arguments, resolving with the result', async () => {
    const invoke = vi.fn(async () => 'pong')
    const guarded = createGuardedInvoke(ALLOWED, invoke)
    await expect(guarded('plugin:hello:echo', 1, { a: 2 })).resolves.toBe('pong')
    expect(invoke).toHaveBeenCalledWith('plugin:hello:echo', 1, { a: 2 })
  })

  it('rejects a channel outside the allowlist without calling ipc', async () => {
    const invoke = vi.fn(async () => 'x')
    const guarded = createGuardedInvoke(ALLOWED, invoke)
    await expect(guarded('desktop:set-appearance')).rejects.toThrow(
      'Channel not allowed: desktop:set-appearance'
    )
    expect(invoke).not.toHaveBeenCalled()
  })

  it('returns a rejected promise instead of throwing synchronously', async () => {
    const guarded = createGuardedInvoke(ALLOWED, vi.fn())
    let result: Promise<unknown> | undefined
    expect(() => (result = guarded('nope'))).not.toThrow()
    await expect(result).rejects.toThrow('Channel not allowed')
  })

  it('rejects everything when the allowlist is empty', async () => {
    const invoke = vi.fn()
    const guarded = createGuardedInvoke([], invoke)
    await expect(guarded('plugin:hello:ping')).rejects.toThrow('Channel not allowed')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('matches channels exactly', async () => {
    const invoke = vi.fn(async () => 1)
    const guarded = createGuardedInvoke(ALLOWED, invoke)
    for (const channel of [
      'plugin:hello:ping ',
      'PLUGIN:HELLO:PING',
      'plugin:hello',
      'plugin:hello:*'
    ]) {
      await expect(guarded(channel)).rejects.toThrow('Channel not allowed')
    }
    expect(invoke).not.toHaveBeenCalled()
  })

  it('rejects object-prototype names and values that are not strings', async () => {
    const invoke = vi.fn()
    const guarded = createGuardedInvoke(ALLOWED, invoke)
    const values: unknown[] = [
      '__proto__',
      'constructor',
      'toString',
      42,
      null,
      undefined,
      Symbol('s')
    ]
    for (const value of values) {
      await expect(guarded(value as string)).rejects.toThrow('Channel not allowed')
    }
    expect(invoke).not.toHaveBeenCalled()
  })

  it('snapshots the allowlist, so later changes to the input do not widen it', async () => {
    const list = ['plugin:hello:ping']
    const invoke = vi.fn(async () => 1)
    const guarded = createGuardedInvoke(list, invoke)
    list.push('desktop:set-appearance')
    await expect(guarded('desktop:set-appearance')).rejects.toThrow('Channel not allowed')
  })

  it('propagates a failure of the underlying invoke', async () => {
    const guarded = createGuardedInvoke(ALLOWED, async () => {
      throw new Error('handler failed')
    })
    await expect(guarded('plugin:hello:ping')).rejects.toThrow('handler failed')
  })
})
