import { describe, expect, it, vi } from 'vitest'
import type { DesktopMainHandler } from '@nuxtbuilder/kit/main'
import register from './main'

/** Runs the plugin's `register` against a fake `handle` and returns the handlers it declared. */
async function registerHandlers() {
  const handle = vi.fn<(channel: string, handler: DesktopMainHandler) => void>()
  await register({ handle })
  return new Map(handle.mock.calls)
}

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/hello' } }

describe('hello main module', () => {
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
