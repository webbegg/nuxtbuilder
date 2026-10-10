import { describe, expect, it, vi } from 'vitest'
import { defineDesktopMain, type DesktopMainContext } from './main'

describe('defineDesktopMain', () => {
  it('returns the register function unchanged', () => {
    const register = vi.fn()
    expect(defineDesktopMain(register)).toBe(register)
  })

  it('lets a register function declare handlers through the context', async () => {
    const handle = vi.fn()
    const ctx: DesktopMainContext = { handle }
    const register = defineDesktopMain(({ handle }) => {
      handle('plugin:hello:ping', (_event, name) => `pong ${String(name)}`)
    })

    await register(ctx)

    expect(handle).toHaveBeenCalledWith('plugin:hello:ping', expect.any(Function))
    const handler = handle.mock.calls[0]![1] as (event: unknown, ...args: unknown[]) => unknown
    expect(handler({ senderFrame: null }, 'x')).toBe('pong x')
  })
})
