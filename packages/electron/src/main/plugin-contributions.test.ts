import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { DesktopMainContext, DesktopMainRegister } from '@nuxtbuilder/kit/main'
import { registerPluginContributions, type PluginContribution } from './plugin-contributions'

interface TestEvent {
  senderFrame: { url: string }
}
const EVENT: TestEvent = { senderFrame: { url: 'http://127.0.0.1:4000/' } }

type Listener = (event: TestEvent, ...args: unknown[]) => unknown

function setup(options: { trusted?: boolean } = {}): {
  ipcMain: { handle: Mock<(channel: string, listener: Listener) => void> }
  guard: Mock<(event: TestEvent) => void>
  listener(channel: string): Listener
} {
  const { trusted = true } = options
  const listeners = new Map<string, Listener>()
  const ipcMain = {
    handle: vi.fn((channel: string, listener: Listener) => {
      listeners.set(channel, listener)
    })
  }
  const guard = vi.fn((): void => {
    if (!trusted) throw new Error('Untrusted IPC sender')
  })
  return {
    ipcMain,
    guard,
    listener: (channel) => {
      const found = listeners.get(channel)
      if (!found) throw new Error(`no listener for ${channel}`)
      return found
    }
  }
}

const plugin = (
  id: string,
  channels: string[],
  register: DesktopMainRegister
): PluginContribution => ({ id, channels, load: async () => ({ default: register }) })

/** A plugin whose main module cannot be loaded (for example it throws at the top level). */
const unloadable = (id: string, load: PluginContribution['load']): PluginContribution => ({
  id,
  channels: [],
  load
})

afterEach(() => {
  vi.useRealTimers()
})

describe('registerPluginContributions', () => {
  it('does nothing when no plugin contributes', async () => {
    const { ipcMain, guard } = setup()
    await registerPluginContributions({ contributions: [], ipcMain, guard })
    expect(ipcMain.handle).not.toHaveBeenCalled()
  })

  it('registers a declared channel with ipcMain', async () => {
    const { ipcMain, guard } = setup()
    const register: DesktopMainRegister = ({ handle }) => handle('plugin:hello:ping', () => 'pong')
    await registerPluginContributions({
      contributions: [plugin('hello', ['plugin:hello:ping'], register)],
      ipcMain,
      guard
    })
    expect(ipcMain.handle).toHaveBeenCalledOnce()
    expect(ipcMain.handle).toHaveBeenCalledWith('plugin:hello:ping', expect.any(Function))
  })

  it('hands the plugin handler the event and the call arguments and returns its result', async () => {
    const { ipcMain, guard, listener } = setup()
    const handler = vi.fn((_event: unknown, a: unknown, b: unknown) => `${a}-${b}`)
    await registerPluginContributions({
      contributions: [
        plugin('hello', ['plugin:hello:join'], ({ handle }) => handle('plugin:hello:join', handler))
      ],
      ipcMain,
      guard
    })
    expect(listener('plugin:hello:join')(EVENT, 'x', 'y')).toBe('x-y')
    expect(handler).toHaveBeenCalledWith(EVENT, 'x', 'y')
  })

  it('runs the trusted-sender guard before the plugin handler', async () => {
    const { ipcMain, guard, listener } = setup()
    const order: string[] = []
    guard.mockImplementation(() => void order.push('guard'))
    await registerPluginContributions({
      contributions: [
        plugin('hello', ['plugin:hello:ping'], ({ handle }) =>
          handle('plugin:hello:ping', () => void order.push('handler'))
        )
      ],
      ipcMain,
      guard
    })
    await listener('plugin:hello:ping')(EVENT)
    expect(order).toEqual(['guard', 'handler'])
    expect(guard).toHaveBeenCalledWith(EVENT)
  })

  it('rejects an untrusted sender without running the plugin handler', async () => {
    const { ipcMain, guard, listener } = setup({ trusted: false })
    const handler = vi.fn()
    await registerPluginContributions({
      contributions: [
        plugin('hello', ['plugin:hello:ping'], ({ handle }) => handle('plugin:hello:ping', handler))
      ],
      ipcMain,
      guard
    })
    await expect(async () => listener('plugin:hello:ping')(EVENT)).rejects.toThrow(
      'Untrusted IPC sender'
    )
    expect(handler).not.toHaveBeenCalled()
  })

  it('rejects a channel the plugin did not declare, naming the plugin and the channel', async () => {
    const { ipcMain, guard } = setup()
    const register: DesktopMainRegister = ({ handle }) => handle('plugin:hello:secret', () => 1)
    await expect(
      registerPluginContributions({
        contributions: [plugin('hello', ['plugin:hello:ping'], register)],
        ipcMain,
        guard
      })
    ).rejects.toThrow(/"hello".*undeclared channel "plugin:hello:secret"/)
    expect(ipcMain.handle).not.toHaveBeenCalled()
  })

  it('rejects a channel declared by another plugin', async () => {
    const { ipcMain, guard } = setup()
    const thief: DesktopMainRegister = ({ handle }) => handle('plugin:hello:ping', () => 'stolen')
    await expect(
      registerPluginContributions({
        contributions: [
          plugin('hello', ['plugin:hello:ping'], () => {}),
          plugin('thief', ['plugin:thief:run'], thief)
        ],
        ipcMain,
        guard
      })
    ).rejects.toThrow(/"thief".*undeclared channel "plugin:hello:ping"/)
    expect(ipcMain.handle).not.toHaveBeenCalled()
  })

  it('rejects a second handler for the same channel and registers nothing for that plugin', async () => {
    const { ipcMain, guard } = setup()
    const register: DesktopMainRegister = ({ handle }) => {
      handle('plugin:hello:ping', () => 'first')
      handle('plugin:hello:ping', () => 'second')
    }
    await expect(
      registerPluginContributions({
        contributions: [plugin('hello', ['plugin:hello:ping'], register)],
        ipcMain,
        guard
      })
    ).rejects.toThrow(
      'Plugin "hello" called handle("plugin:hello:ping") twice. Each channel takes one handler.'
    )
    expect(ipcMain.handle).not.toHaveBeenCalled()
  })

  it('reports an undeclared channel once, not wrapped a second time', async () => {
    const { ipcMain, guard } = setup()
    const register: DesktopMainRegister = ({ handle }) => handle('plugin:hello:nope', () => 1)
    const error = await registerPluginContributions({
      contributions: [plugin('hello', [], register)],
      ipcMain,
      guard
    }).catch((e: Error) => e)
    expect((error as Error).message.match(/"hello"/g)).toHaveLength(1)
  })

  it('waits for an async register before moving on, in manifest order', async () => {
    const { ipcMain, guard } = setup()
    const order: string[] = []
    const slow: DesktopMainRegister = async ({ handle }) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      order.push('slow')
      handle('plugin:slow:a', () => 1)
    }
    const fast: DesktopMainRegister = ({ handle }) => {
      order.push('fast')
      handle('plugin:fast:a', () => 2)
    }
    await registerPluginContributions({
      contributions: [
        plugin('slow', ['plugin:slow:a'], slow),
        plugin('fast', ['plugin:fast:a'], fast)
      ],
      ipcMain,
      guard
    })
    expect(order).toEqual(['slow', 'fast'])
    expect(ipcMain.handle.mock.calls.map(([channel]) => channel)).toEqual([
      'plugin:slow:a',
      'plugin:fast:a'
    ])
  })

  it('fails fast when register throws: names the plugin, keeps the cause, skips later plugins', async () => {
    const { ipcMain, guard } = setup()
    const cause = new Error('disk is full')
    const later = vi.fn()
    const error = await registerPluginContributions({
      contributions: [
        plugin('broken', ['plugin:broken:a'], () => {
          throw cause
        }),
        plugin('later', ['plugin:later:a'], later)
      ],
      ipcMain,
      guard
    }).catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe(
      'Plugin "broken" failed to register its main-process handlers: disk is full'
    )
    expect((error as Error).cause).toBe(cause)
    expect(later).not.toHaveBeenCalled()
  })

  it('fails fast when an async register rejects', async () => {
    const { ipcMain, guard } = setup()
    await expect(
      registerPluginContributions({
        contributions: [
          plugin('broken', [], async () => {
            throw new Error('nope')
          })
        ],
        ipcMain,
        guard
      })
    ).rejects.toThrow(/Plugin "broken" failed to register.*nope/)
  })

  it('describes a non-Error rejection', async () => {
    const { ipcMain, guard } = setup()
    await expect(
      registerPluginContributions({
        contributions: [
          plugin('odd', [], () => {
            throw 'plain string'
          })
        ],
        ipcMain,
        guard
      })
    ).rejects.toThrow('Plugin "odd" failed to register its main-process handlers: plain string')
  })

  it('passes the same context shape plugins are typed against', async () => {
    const { ipcMain, guard } = setup()
    let received: DesktopMainContext | undefined
    await registerPluginContributions({
      contributions: [plugin('hello', [], (ctx) => void (received = ctx))],
      ipcMain,
      guard
    })
    expect(Object.keys(received ?? {})).toEqual(['handle'])
  })
})

describe('registerPluginContributions: loading the plugin module', () => {
  it('fails fast when the module throws while loading, names the plugin and keeps the cause', async () => {
    const { ipcMain, guard } = setup()
    const cause = new Error('boom at the top level')
    const later = vi.fn()
    const error = await registerPluginContributions({
      contributions: [
        unloadable('broken', () => Promise.reject(cause)),
        plugin('later', [], later)
      ],
      ipcMain,
      guard
    }).catch((e: Error) => e)
    expect((error as Error).message).toBe(
      'Plugin "broken" failed to register its main-process handlers: boom at the top level'
    )
    expect((error as Error).cause).toBe(cause)
    expect(later).not.toHaveBeenCalled()
  })

  it('fails fast when load() throws synchronously', async () => {
    const { ipcMain, guard } = setup()
    await expect(
      registerPluginContributions({
        contributions: [
          unloadable('broken', () => {
            throw new Error('sync boom')
          })
        ],
        ipcMain,
        guard
      })
    ).rejects.toThrow('Plugin "broken" failed to register its main-process handlers: sync boom')
  })

  it('fails fast when the module has no default export function', async () => {
    const { ipcMain, guard } = setup()
    await expect(
      registerPluginContributions({
        contributions: [unloadable('odd', async () => ({ default: 'not a function' }) as never)],
        ipcMain,
        guard
      })
    ).rejects.toThrow(/Plugin "odd".*default export.*defineDesktopMain/)
  })
})

describe('registerPluginContributions: timeout', () => {
  const never = (): Promise<never> => new Promise(() => {})

  it('fails with a timeout naming the plugin when register never settles', async () => {
    vi.useFakeTimers()
    const { ipcMain, guard } = setup()
    const later = vi.fn()
    const result = registerPluginContributions({
      contributions: [plugin('hung', [], never), plugin('later', [], later)],
      ipcMain,
      guard
    }).catch((e: Error) => e)

    await vi.advanceTimersByTimeAsync(9_999)
    // Still waiting: nothing has failed yet.
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)

    const error = (await result) as Error
    expect(error.message).toBe('Plugin "hung" did not finish registering within 10000ms')
    expect(error.name).toBe('PluginContributionError')
    expect(later).not.toHaveBeenCalled()
  })

  it('fails with the same timeout when loading the module never settles', async () => {
    vi.useFakeTimers()
    const { ipcMain, guard } = setup()
    const result = registerPluginContributions({
      contributions: [unloadable('stuck', never)],
      ipcMain,
      guard
    }).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(((await result) as Error).message).toBe(
      'Plugin "stuck" did not finish registering within 10000ms'
    )
  })

  it('takes the timeout from the options', async () => {
    vi.useFakeTimers()
    const { ipcMain, guard } = setup()
    const result = registerPluginContributions({
      contributions: [plugin('hung', [], never)],
      ipcMain,
      guard,
      timeoutMs: 250
    }).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(250)
    expect(((await result) as Error).message).toBe(
      'Plugin "hung" did not finish registering within 250ms'
    )
  })

  it('does not time out a plugin that finishes in time, and leaves no timer behind', async () => {
    vi.useFakeTimers()
    const { ipcMain, guard } = setup()
    const slow: DesktopMainRegister = async ({ handle }) => {
      await new Promise((resolve) => setTimeout(resolve, 900))
      handle('plugin:slow:a', () => 1)
    }
    const result = registerPluginContributions({
      contributions: [plugin('slow', ['plugin:slow:a'], slow)],
      ipcMain,
      guard,
      timeoutMs: 1_000
    })
    await vi.advanceTimersByTimeAsync(900)
    await result
    expect(ipcMain.handle).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves nothing registered for a plugin that times out after calling handle', async () => {
    vi.useFakeTimers()
    const { ipcMain, guard } = setup()
    let lateHandle: (() => void) | undefined
    const result = registerPluginContributions({
      contributions: [
        plugin('hung', ['plugin:hung:a', 'plugin:hung:b'], ({ handle }) => {
          handle('plugin:hung:a', () => 1)
          lateHandle = () => handle('plugin:hung:b', () => 2)
          return new Promise<void>(() => {})
        })
      ],
      ipcMain,
      guard,
      timeoutMs: 100
    }).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(100)
    await result

    // The first handler was only buffered: a failed plugin registers nothing.
    expect(ipcMain.handle).not.toHaveBeenCalled()
    // A register that resumes after the timeout cannot register anything either.
    expect(lateHandle).toThrow(/Plugin "hung".*after registration ended/)
    expect(ipcMain.handle).not.toHaveBeenCalled()
  })

  it('registers a plugin handlers only once its register has settled', async () => {
    const { ipcMain, guard } = setup()
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const result = registerPluginContributions({
      contributions: [
        plugin('slow', ['plugin:slow:a'], async ({ handle }) => {
          handle('plugin:slow:a', () => 1)
          await gate
        })
      ],
      ipcMain,
      guard
    })
    await Promise.resolve()
    expect(ipcMain.handle).not.toHaveBeenCalled()
    release()
    await result
    expect(ipcMain.handle).toHaveBeenCalledOnce()
  })

  it('leaves nothing registered for a plugin that throws after calling handle', async () => {
    const { ipcMain, guard } = setup()
    await expect(
      registerPluginContributions({
        contributions: [
          plugin('broken', ['plugin:broken:a'], ({ handle }) => {
            handle('plugin:broken:a', () => 1)
            throw new Error('late failure')
          })
        ],
        ipcMain,
        guard
      })
    ).rejects.toThrow(/late failure/)
    expect(ipcMain.handle).not.toHaveBeenCalled()
  })
})
