import { describe, expect, it, vi } from 'vitest'
import { ACCOUNT_CHANNELS, requestAccount, type GoogleAccount } from './account'

const signedIn: GoogleAccount = { status: 'signed-in', email: 'ada@example.com' }
const signedOut: GoogleAccount = { status: 'signed-out' }

describe('requestAccount', () => {
  it('shows the account the channel answers', async () => {
    const show = vi.fn()
    const invoke = vi.fn(async () => signedOut)

    await requestAccount(invoke, ACCOUNT_CHANNELS.signOut, show)

    expect(invoke).toHaveBeenCalledWith(ACCOUNT_CHANNELS.signOut)
    expect(show).toHaveBeenCalledWith(signedOut)
  })

  it('keeps the shown account when the channel answers nothing (no desktop)', async () => {
    const show = vi.fn()

    await requestAccount(async () => undefined, ACCOUNT_CHANNELS.signOut, show)

    expect(show).not.toHaveBeenCalled()
  })

  it('reads the account again when the channel fails, then rejects with its error', async () => {
    const show = vi.fn()
    const invoke = vi.fn(async (channel: string) => {
      if (channel === ACCOUNT_CHANNELS.signOut) throw new Error('Could not remove the session.')
      return signedIn
    })

    await expect(requestAccount(invoke, ACCOUNT_CHANNELS.signOut, show)).rejects.toThrow(
      'Could not remove the session.'
    )
    expect(invoke).toHaveBeenLastCalledWith(ACCOUNT_CHANNELS.account)
    expect(show).toHaveBeenCalledWith(signedIn)
  })

  it('rejects with the read error when reading the account again fails too', async () => {
    const show = vi.fn()
    const invoke = vi.fn(async (channel: string): Promise<GoogleAccount> => {
      throw new Error(channel === ACCOUNT_CHANNELS.account ? 'The host is gone.' : 'Sign-out failed.')
    })

    await expect(requestAccount(invoke, ACCOUNT_CHANNELS.signOut, show)).rejects.toThrow(
      'The host is gone.'
    )
    expect(show).not.toHaveBeenCalled()
  })
})
