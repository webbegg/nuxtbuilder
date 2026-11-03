import { describe, expect, it, vi } from 'vitest'
import type { DesktopMainHandler } from '@nuxtbuilder/kit/main'
import register from './main'

/** A fake main-module context recording every call. */
function fakeContext() {
  return {
    handle: vi.fn<(channel: string, handler: DesktopMainHandler) => void>(),
    onStart: vi.fn(),
    onStop: vi.fn(),
    onResume: vi.fn(),
    tray: { set: vi.fn(), clear: vi.fn() },
    alerts: { open: vi.fn(), update: vi.fn(), close: vi.fn() },
    openExternal: vi.fn<(url: string) => Promise<void>>(),
    signIn: vi.fn(),
    secrets: { get: vi.fn(), set: vi.fn(), delete: vi.fn() },
    storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn() }
  }
}

/** Runs the plugin's `register` against a fake context and returns the handlers it declared. */
async function registerHandlers() {
  const ctx = fakeContext()
  await register(ctx)
  return new Map(ctx.handle.mock.calls)
}

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/hello' } }

describe('hello main module', () => {
  it('only answers IPC: no lifecycle hooks, tray items, alerts or browser', async () => {
    const ctx = fakeContext()
    await register(ctx)
    expect(ctx.onStart).not.toHaveBeenCalled()
    expect(ctx.onStop).not.toHaveBeenCalled()
    expect(ctx.onResume).not.toHaveBeenCalled()
    expect(ctx.tray.set).not.toHaveBeenCalled()
    expect(ctx.alerts.open).not.toHaveBeenCalled()
    expect(ctx.openExternal).not.toHaveBeenCalled()
  })

  it('handles plugin:hello:greet and nothing else', async () => {
    const handlers = await registerHandlers()
    expect([...handlers.keys()]).toEqual(['plugin:hello:greet'])
  })

  it('greets the name it is given', async () => {
    const greet = (await registerHandlers()).get('plugin:hello:greet')!
    expect(await greet(EVENT, 'Ada')).toBe('Hello, Ada! This greeting came from the Electron main process.')
  })

  it.each([undefined, '', '   ', 42, { name: 'Ada' }])(
    'falls back to "world" for the untrusted argument %j',
    async (name) => {
      const greet = (await registerHandlers()).get('plugin:hello:greet')!
      expect(await greet(EVENT, name)).toBe(
        'Hello, world! This greeting came from the Electron main process.'
      )
    }
  )
})
