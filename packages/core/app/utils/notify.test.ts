import { describe, expect, it, vi } from 'vitest'
import { errorToast, readableError, successToast } from './notify'

describe('readableError', () => {
  it('drops the wrapper Electron puts around an error from the main process', () => {
    const cause = new Error('Error invoking remote method \'plugin:github:unread\': Error: Sign in with `gh auth login`.')
    expect(readableError(cause)).toBe('Sign in with `gh auth login`.')
  })

  it('keeps an error thrown with another type, without its type', () => {
    const cause = new Error('Error invoking remote method \'x\': TypeError: fetch failed')
    expect(readableError(cause)).toBe('fetch failed')
  })

  it('reads errors, strings and other values', () => {
    expect(readableError(new Error('Offline'))).toBe('Offline')
    expect(readableError('Offline')).toBe('Offline')
    expect(readableError(undefined)).toBe('Something went wrong.')
    expect(readableError(new Error(''))).toBe('Something went wrong.')
  })
})

describe('errorToast', () => {
  it('titles the failure, describes its cause and offers to copy it', async () => {
    const copy = vi.fn(async () => {})
    const toast = errorToast('Could not save the plan', new Error('Disk full'), copy)

    expect(toast).toMatchObject({
      title: 'Could not save the plan',
      description: 'Disk full',
      color: 'error',
      icon: 'i-lucide-circle-alert'
    })
    expect(toast.actions).toHaveLength(1)
    expect(toast.actions![0]).toMatchObject({ label: 'Copy error', icon: 'i-lucide-copy' })

    toast.actions![0]!.onClick!()
    await vi.waitFor(() => expect(copy).toHaveBeenCalledWith('Could not save the plan: Disk full'))
  })

  it('has no description and nothing to copy without a cause', () => {
    for (const cause of [undefined, null]) {
      const toast = errorToast('Could not save the plan', cause, vi.fn())
      expect(toast.description).toBeUndefined()
      expect(toast.actions).toBeUndefined()
    }
  })

  it('does not throw when copying fails, at once or later', async () => {
    const throwing = errorToast('Failed', new Error('x'), () => {
      throw new TypeError('navigator.clipboard is undefined')
    })
    const rejecting = errorToast('Failed', new Error('x'), () => Promise.reject(new Error('denied')))

    expect(() => throwing.actions![0]!.onClick()).not.toThrow()
    expect(() => rejecting.actions![0]!.onClick()).not.toThrow()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
})

describe('successToast', () => {
  it('confirms with a check, without actions', () => {
    expect(successToast('Saved', 'Your plan is saved.')).toEqual({
      title: 'Saved',
      description: 'Your plan is saved.',
      color: 'success',
      icon: 'i-lucide-circle-check'
    })
  })
})
