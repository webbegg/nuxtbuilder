import { describe, expect, it, vi } from 'vitest'
import { handleMenuActions } from './menu-actions'

describe('handleMenuActions', () => {
  it('opens Settings on the menu\'s open-settings command', () => {
    let send: ((action: 'open-settings') => void) | undefined
    const openSettings = vi.fn()
    const onMenuAction = (listener: (action: 'open-settings') => void): (() => void) => {
      send = listener
      return () => {}
    }
    handleMenuActions({ onMenuAction }, { openSettings })
    send?.('open-settings')
    expect(openSettings).toHaveBeenCalledOnce()
  })

  it('does nothing outside Electron', () => {
    expect(() => handleMenuActions(undefined, { openSettings: vi.fn() })).not.toThrow()
  })
})
