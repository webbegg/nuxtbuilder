import { describe, expect, it, vi } from 'vitest'
import {
  changeNotificationsEnabled,
  loadNotificationsEnabled,
  notificationsErrorToast
} from './desktop-notifications'

describe('loadNotificationsEnabled', () => {
  it('reads the switch from the host', async () => {
    await expect(loadNotificationsEnabled({ getNotificationsEnabled: async () => false })).resolves.toBe(false)
    await expect(loadNotificationsEnabled({ getNotificationsEnabled: async () => true })).resolves.toBe(true)
  })

  it('is undefined, so the switch is hidden, without a bridge, in an older host, after a failed read or for a value that is not a boolean', async () => {
    await expect(loadNotificationsEnabled(undefined)).resolves.toBeUndefined()
    await expect(loadNotificationsEnabled({})).resolves.toBeUndefined()
    await expect(
      loadNotificationsEnabled({ getNotificationsEnabled: () => Promise.reject(new Error('Untrusted IPC sender')) })
    ).resolves.toBeUndefined()
    await expect(
      loadNotificationsEnabled({ getNotificationsEnabled: async () => 'on' as unknown as boolean })
    ).resolves.toBeUndefined()
  })
})

describe('changeNotificationsEnabled', () => {
  it('saves the switch and resolves with what the host saved', async () => {
    const setNotificationsEnabled = vi.fn(async (enabled: boolean) => enabled)
    await expect(changeNotificationsEnabled({ setNotificationsEnabled }, false)).resolves.toBe(false)
    expect(setNotificationsEnabled).toHaveBeenCalledWith(false)
  })

  it('rejects without a bridge and when the host fails', async () => {
    await expect(changeNotificationsEnabled(undefined, true)).rejects.toThrow('Notifications are not available')
    await expect(
      changeNotificationsEnabled({ setNotificationsEnabled: () => Promise.reject(new Error('read-only disk')) }, true)
    ).rejects.toThrow('read-only disk')
  })
})

describe('notificationsErrorToast', () => {
  it('says the switch was left as it was, without the raw error', () => {
    expect(notificationsErrorToast()).toEqual({
      title: 'Could not change notifications',
      description: 'The setting was left as it was.',
      color: 'error'
    })
  })
})
