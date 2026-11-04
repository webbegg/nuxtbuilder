import { describe, expect, it, vi } from 'vitest'
import { loadApiKeyState } from './api-key'

describe('loadApiKeyState', () => {
  it('is unavailable outside the desktop app, where there is nothing to invoke', async () => {
    expect(await loadApiKeyState(undefined)).toBe('unavailable')
  })

  it('reads whether a key is set from the status channel', async () => {
    const invoke = vi.fn(async () => ({ set: true }))

    expect(await loadApiKeyState(invoke)).toBe('set')
    expect(invoke).toHaveBeenCalledWith('plugin:ai-chat:api-key')
  })

  it('is missing when no key is set', async () => {
    expect(await loadApiKeyState(async () => ({ set: false }))).toBe('missing')
  })

  it.each([undefined, null, {}, { set: 'yes' }, 'set'])(
    'counts the unexpected answer %j as missing',
    async (answer) => {
      expect(await loadApiKeyState(async () => answer)).toBe('missing')
    }
  )

  it('lets a failed call fail', async () => {
    await expect(
      loadApiKeyState(async () => {
        throw new Error('IPC failed')
      })
    ).rejects.toThrow('IPC failed')
  })
})
