import { describe, expect, it, vi } from 'vitest'
import { createLoginItemHandlers, type LoginItemHandlers } from './login-item-ipc'
import type { LoginItem, LoginItemState } from './login-item'

const EVENT = { id: 'event' }

function setup(options: { trusted?: boolean; state?: LoginItemState } = {}): {
  handlers: LoginItemHandlers<typeof EVENT>
  loginItem: LoginItem
  guard: () => void
} {
  const { trusted = true, state = 'disabled' } = options
  const loginItem: LoginItem = {
    getState: vi.fn(async () => state),
    setEnabled: vi.fn(async (enabled: boolean) => (enabled ? 'enabled' : 'disabled')),
    wasStartedAtLogin: vi.fn(() => false)
  }
  const guard = vi.fn((): void => {
    if (!trusted) throw new Error('Untrusted IPC sender')
  })
  return { handlers: createLoginItemHandlers({ loginItem, guard }), loginItem, guard }
}

describe('open at login: get', () => {
  it('reports the login-item state to a trusted sender', async () => {
    const { handlers, guard } = setup({ state: 'requires-approval' })
    await expect(handlers.get(EVENT)).resolves.toBe('requires-approval')
    expect(guard).toHaveBeenCalledWith(EVENT)
  })

  it('rejects an untrusted sender without reading the OS', async () => {
    const { handlers, loginItem } = setup({ trusted: false })
    await expect(handlers.get(EVENT)).rejects.toThrow('Untrusted IPC sender')
    expect(loginItem.getState).not.toHaveBeenCalled()
  })
})

describe('open at login: set', () => {
  it('switches the login item on or off and reports the new state', async () => {
    const { handlers, loginItem } = setup()
    await expect(handlers.set(EVENT, true)).resolves.toBe('enabled')
    await expect(handlers.set(EVENT, false)).resolves.toBe('disabled')
    expect(loginItem.setEnabled).toHaveBeenNthCalledWith(1, true)
    expect(loginItem.setEnabled).toHaveBeenNthCalledWith(2, false)
  })

  it('rejects an untrusted sender without touching the login item', async () => {
    const { handlers, loginItem } = setup({ trusted: false })
    await expect(handlers.set(EVENT, true)).rejects.toThrow('Untrusted IPC sender')
    expect(loginItem.setEnabled).not.toHaveBeenCalled()
  })

  it.each([undefined, 'true', 1, null, {}])('rejects the non-boolean value %j', async (value) => {
    const { handlers, loginItem } = setup()
    await expect(handlers.set(EVENT, value)).rejects.toThrow('Invalid open-at-login value')
    expect(loginItem.setEnabled).not.toHaveBeenCalled()
  })
})
