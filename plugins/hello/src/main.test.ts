import { describe, expect, it } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import register from './main'

/** Runs the plugin's `register` against a fake context and returns the handlers it declared. */
async function registerHandlers() {
  const ctx = fakeDesktopMainContext()
  await register(ctx)
  return ctx.handlers
}

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/hello' } }

describe('hello main module', () => {
  it('only answers IPC: no lifecycle hooks, pushes, tray items, alerts or browser', async () => {
    const ctx = fakeDesktopMainContext()
    await register(ctx)
    expect(ctx.hooks).toEqual({ start: [], stop: [], resume: [], clockChange: [] })
    expect(ctx.pushed).toEqual([])
    expect(ctx.trayItems).toEqual([])
    expect(ctx.alert).toBeUndefined()
    expect(ctx.openedUrls).toEqual([])
  })

  it('pushes the number of greetings so far on plugin:hello:greeted after each greeting', async () => {
    const ctx = fakeDesktopMainContext()
    await register(ctx)
    const greet = ctx.handlers.get('plugin:hello:greet')!
    await greet(EVENT, 'Ada')
    await greet(EVENT, 42)
    expect(ctx.pushed).toEqual([
      { channel: 'plugin:hello:greeted', data: { count: 1 } },
      { channel: 'plugin:hello:greeted', data: { count: 2 } }
    ])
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
