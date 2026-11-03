import { describe, expect, it, vi } from 'vitest'
import {
  LOGIN_ITEM_STATES,
  changeOpenAtLogin,
  loadOpenAtLogin,
  openAtLoginErrorToast,
  openAtLoginView
} from './open-at-login'

describe('open at login: what the switch shows', () => {
  it('pins the login-item states the host reports', () => {
    expect(LOGIN_ITEM_STATES).toEqual(['enabled', 'disabled', 'requires-approval', 'unsupported'])
  })

  it('shows the switch on when the login item is enabled', () => {
    expect(openAtLoginView('enabled')).toEqual({ visible: true, checked: true })
  })

  it('shows the switch off when the login item is disabled', () => {
    expect(openAtLoginView('disabled')).toEqual({ visible: true, checked: false })
  })

  it('keeps the switch on and says approval is needed in System Settings', () => {
    expect(openAtLoginView('requires-approval')).toEqual({
      visible: true,
      checked: true,
      message:
        'Open at login needs your approval in System Settings → General → Login Items.'
    })
  })

  it('hides the switch when open at login is unsupported', () => {
    expect(openAtLoginView('unsupported')).toEqual({ visible: false, checked: false })
  })

  it('hides the switch until the state is known', () => {
    expect(openAtLoginView(undefined)).toEqual({ visible: false, checked: false })
  })
})

describe('open at login: reading the state', () => {
  it('reads the state from the desktop bridge', async () => {
    const desktop = { getOpenAtLogin: vi.fn(async () => 'requires-approval' as const) }
    await expect(loadOpenAtLogin(desktop)).resolves.toBe('requires-approval')
  })

  it('is unsupported in a regular browser', async () => {
    await expect(loadOpenAtLogin(undefined)).resolves.toBe('unsupported')
  })

  it('is unsupported when the bridge has no open-at-login method', async () => {
    await expect(loadOpenAtLogin({})).resolves.toBe('unsupported')
  })

  it('is unsupported when reading fails', async () => {
    const desktop = { getOpenAtLogin: vi.fn(async () => Promise.reject(new Error('boom'))) }
    await expect(loadOpenAtLogin(desktop)).resolves.toBe('unsupported')
  })

  it('is unsupported when the bridge answers with an unknown state', async () => {
    const desktop = { getOpenAtLogin: vi.fn(async () => 'maybe') }
    await expect(loadOpenAtLogin(desktop as never)).resolves.toBe('unsupported')
  })
})

describe('open at login: switching', () => {
  it('asks the host to switch and returns the state it reports', async () => {
    const desktop = { setOpenAtLogin: vi.fn(async () => 'requires-approval' as const) }
    await expect(changeOpenAtLogin(desktop, true)).resolves.toBe('requires-approval')
    expect(desktop.setOpenAtLogin).toHaveBeenCalledExactlyOnceWith(true)
  })

  it('rejects when the host fails to switch', async () => {
    const desktop = { setOpenAtLogin: vi.fn(async () => Promise.reject(new Error('denied'))) }
    await expect(changeOpenAtLogin(desktop, false)).rejects.toThrow('denied')
  })

  it('rejects when there is no desktop bridge', async () => {
    await expect(changeOpenAtLogin(undefined, true)).rejects.toThrow(
      'Open at login is not available'
    )
  })

  it('has an error toast without the raw error', () => {
    expect(openAtLoginErrorToast()).toEqual({
      title: 'Could not change open at login',
      description: 'The setting was left as it was.',
      color: 'error'
    })
  })
})
