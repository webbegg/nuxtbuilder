import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type {
  DesktopMainContext,
  DesktopMainRegister,
  DesktopSecrets,
  DesktopSignInProvider,
  DesktopStorage
} from '@nuxtbuilder/kit/main'
import {
  registerPluginContributions,
  type PluginContribution,
  type PluginServices,
  type RegisteredPlugins,
  type RegisterPluginsOptions
} from './plugin-contributions'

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
    expect(Object.keys(received ?? {})).toEqual([
      'handle',
      'push',
      'onStart',
      'onStop',
      'onResume',
      'onClockChange',
      'tray',
      'alerts',
      'badge',
      'notify',
      'openExternal',
      'signIn',
      'secrets',
      'storage',
      'devSeed',
      'dataDirectory',
      'pickFolder',
      'options',
      'addAction',
      'assistant'
    ])
  })

  it('hands each plugin its own options from the manifest, and {} when it has none', async () => {
    const { ipcMain, guard } = setup()
    const seen: Record<string, unknown> = {}
    const recordOptions =
      (id: string): DesktopMainRegister =>
      ({ options }) =>
        void (seen[id] = options)
    await registerPluginContributions({
      contributions: [
        { ...plugin('calendar', [], recordOptions('calendar')), options: { clientId: 'client' } },
        plugin('hello', [], recordOptions('hello'))
      ],
      ipcMain,
      guard
    })
    expect(seen).toEqual({ calendar: { clientId: 'client' }, hello: {} })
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

/** Registers `contributions` against a fake ipcMain and returns what the host drives later. */
async function registered(
  contributions: PluginContribution[],
  log = { error: vi.fn() }
): Promise<{ plugins: RegisteredPlugins; log: { error: Mock } }> {
  const { ipcMain, guard } = setup()
  const plugins = await registerPluginContributions({ contributions, ipcMain, guard, log })
  return { plugins, log }
}

const labels = (groups: { id: string; items: { label: string }[] }[]): string[] =>
  groups.map(({ id, items }) => `${id}:${items.map((i) => i.label).join(',')}`)

describe('registerPluginContributions: start hooks', () => {
  it('runs no start hook while registering, then every one in manifest order on start', async () => {
    const calls: string[] = []
    const { plugins } = await registered([
      plugin('a', [], ({ onStart }) => {
        onStart(() => void calls.push('a1'))
        onStart(async () => void calls.push('a2'))
      }),
      plugin('b', [], ({ onStart }) => onStart(() => void calls.push('b')))
    ])
    expect(calls).toEqual([])
    await plugins.start()
    expect(calls).toEqual(['a1', 'a2', 'b'])
  })

  it('waits for an asynchronous start hook before starting the next plugin', async () => {
    const calls: string[] = []
    let release!: () => void
    const { plugins } = await registered([
      plugin('slow', [], ({ onStart }) =>
        onStart(() => new Promise<void>((resolve) => (release = resolve)))
      ),
      plugin('next', [], ({ onStart }) => onStart(() => void calls.push('next')))
    ])
    const done = plugins.start()
    await Promise.resolve()
    expect(calls).toEqual([])
    release()
    await done
    expect(calls).toEqual(['next'])
  })

  it('fails fast on a failing start hook, names the plugin and keeps the cause', async () => {
    const cause = new Error('cannot schedule')
    const later = vi.fn()
    const { plugins } = await registered([
      plugin('broken', [], ({ onStart }) =>
        onStart(() => {
          throw cause
        })
      ),
      plugin('later', [], ({ onStart }) => onStart(later))
    ])
    const error = (await plugins.start().catch((e: Error) => e)) as Error
    expect(error.message).toBe('Plugin "broken" failed to start: cannot schedule')
    expect(error.cause).toBe(cause)
    expect(later).not.toHaveBeenCalled()
  })

  it('fails when a start hook does not finish within the timeout', async () => {
    vi.useFakeTimers()
    const { ipcMain, guard } = setup()
    const plugins = await registerPluginContributions({
      contributions: [plugin('hung', [], ({ onStart }) => onStart(() => new Promise(() => {})))],
      ipcMain,
      guard,
      timeoutMs: 250
    })
    const result = plugins.start().catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(250)
    expect(((await result) as Error).message).toBe(
      'Plugin "hung" did not finish starting within 250ms'
    )
    expect(vi.getTimerCount()).toBe(0)
  })

  it('refuses lifecycle hooks added after registration ended', async () => {
    let ctx: DesktopMainContext | undefined
    await registered([plugin('late', [], (c) => void (ctx = c))])
    expect(() => ctx?.onStart(() => {})).toThrow(
      'Plugin "late" called onStart() after registration ended.'
    )
    expect(() => ctx?.onStop(() => {})).toThrow(/"late" called onStop\(\)/)
    expect(() => ctx?.onResume(() => {})).toThrow(/"late" called onResume\(\)/)
    expect(() => ctx?.onClockChange(() => {})).toThrow(/"late" called onClockChange\(\)/)
  })

  it('starts, stops and resumes a plugin that only uses handle without doing anything', async () => {
    const { plugins } = await registered([
      plugin('hello', ['plugin:hello:greet'], ({ handle }) => handle('plugin:hello:greet', () => 1))
    ])
    await plugins.start()
    await plugins.resume()
    await plugins.clockChange()
    await plugins.stop()
    expect(plugins.trayGroups()).toEqual([])
  })
})

describe('registerPluginContributions: stop hooks', () => {
  it('runs every stop hook of the started plugins', async () => {
    const calls: string[] = []
    const { plugins } = await registered([
      plugin('a', [], ({ onStop }) => onStop(() => void calls.push('a'))),
      plugin('b', [], ({ onStop }) => onStop(async () => void calls.push('b')))
    ])
    await plugins.start()
    await plugins.stop()
    expect(calls.sort()).toEqual(['a', 'b'])
  })

  it('runs no stop hook before the plugins started', async () => {
    const stop = vi.fn()
    const { plugins } = await registered([plugin('a', [], ({ onStop }) => onStop(stop))])
    await plugins.stop()
    expect(stop).not.toHaveBeenCalled()
  })

  it('stops the plugins whose start ran, including the one that failed, but not later ones', async () => {
    const calls: string[] = []
    const { plugins } = await registered([
      plugin('ok', [], ({ onStop }) => onStop(() => void calls.push('ok'))),
      plugin('broken', [], ({ onStart, onStop }) => {
        onStart(() => {
          throw new Error('boom')
        })
        onStop(() => void calls.push('broken'))
      }),
      plugin('never', [], ({ onStop }) => onStop(() => void calls.push('never')))
    ])
    await plugins.start().catch(() => {})
    await plugins.stop()
    expect(calls.sort()).toEqual(['broken', 'ok'])
  })

  it('logs a failing stop hook, still runs the others and never rejects', async () => {
    const other = vi.fn()
    const { plugins, log } = await registered([
      plugin('broken', [], ({ onStop }) =>
        onStop(() => {
          throw new Error('cannot flush')
        })
      ),
      plugin('other', [], ({ onStop }) => onStop(other))
    ])
    await plugins.start()
    await expect(plugins.stop()).resolves.toBeUndefined()
    expect(other).toHaveBeenCalledOnce()
    expect(log.error).toHaveBeenCalledWith('[plugins] "broken" failed to stop', expect.any(Error))
  })
})

describe('registerPluginContributions: resume hooks', () => {
  it('runs every resume hook each time the system resumes', async () => {
    const a = vi.fn()
    const b = vi.fn()
    const { plugins } = await registered([
      plugin('a', [], ({ onResume }) => onResume(a)),
      plugin('b', [], ({ onResume }) => onResume(b))
    ])
    await plugins.start()
    await plugins.resume()
    await plugins.resume()
    expect(a).toHaveBeenCalledTimes(2)
    expect(b).toHaveBeenCalledTimes(2)
  })

  it('logs a failing resume hook, still runs the others and never rejects', async () => {
    const other = vi.fn()
    const { plugins, log } = await registered([
      plugin('broken', [], ({ onResume }) => onResume(() => Promise.reject(new Error('offline')))),
      plugin('other', [], ({ onResume }) => onResume(other))
    ])
    await plugins.start()
    await expect(plugins.resume()).resolves.toBeUndefined()
    expect(other).toHaveBeenCalledOnce()
    expect(log.error).toHaveBeenCalledWith('[plugins] "broken" failed to resume', expect.any(Error))
  })
})

describe('registerPluginContributions: clock-change hooks', () => {
  it('runs every clock-change hook each time the clock changes', async () => {
    const a = vi.fn()
    const b = vi.fn()
    const { plugins } = await registered([
      plugin('a', [], ({ onClockChange }) => onClockChange(a)),
      plugin('b', [], ({ onClockChange }) => onClockChange(b))
    ])
    await plugins.start()
    await plugins.clockChange()
    await plugins.clockChange()
    expect(a).toHaveBeenCalledTimes(2)
    expect(b).toHaveBeenCalledTimes(2)
  })

  it('logs a failing clock-change hook, still runs the others and never rejects', async () => {
    const other = vi.fn()
    const { plugins, log } = await registered([
      plugin('broken', [], ({ onClockChange }) =>
        onClockChange(() => Promise.reject(new Error('cannot plan')))
      ),
      plugin('other', [], ({ onClockChange }) => onClockChange(other))
    ])
    await plugins.start()
    await expect(plugins.clockChange()).resolves.toBeUndefined()
    expect(other).toHaveBeenCalledOnce()
    expect(log.error).toHaveBeenCalledWith(
      '[plugins] "broken" failed to handle a clock change',
      expect.any(Error)
    )
  })
})

describe('registerPluginContributions: tray items', () => {
  it("groups each plugin's items under its id, in manifest order", async () => {
    const { plugins } = await registered([
      plugin('b-first', [], ({ tray }) => tray.set([{ label: 'B', click: () => {} }])),
      plugin('a-second', [], ({ tray }) =>
        tray.set([
          { label: 'A1', click: () => {} },
          { label: 'A2', enabled: false, click: () => {} }
        ])
      )
    ])
    expect(labels(plugins.trayGroups())).toEqual(['b-first:B', 'a-second:A1,A2'])
    expect(plugins.trayGroups()[1]?.items[1]?.enabled).toBe(false)
  })

  it('keeps manifest order when a later plugin sets its items first', async () => {
    const trays: DesktopMainContext['tray'][] = []
    const { plugins } = await registered([
      plugin('a', [], ({ tray }) => void trays.push(tray)),
      plugin('b', [], ({ tray }) => void trays.push(tray))
    ])
    trays[1]?.set([{ label: 'B', click: () => {} }])
    trays[0]?.set([{ label: 'A', click: () => {} }])
    expect(labels(plugins.trayGroups())).toEqual(['a:A', 'b:B'])
  })

  it("updating or clearing a plugin's items changes only its own group", async () => {
    const trays: DesktopMainContext['tray'][] = []
    const { plugins } = await registered([
      plugin('a', [], ({ tray }) => {
        trays.push(tray)
        tray.set([{ label: 'A', click: () => {} }])
      }),
      plugin('b', [], ({ tray }) => {
        trays.push(tray)
        tray.set([{ label: 'B', click: () => {} }])
      })
    ])
    trays[0]?.set([{ label: 'A updated', click: () => {} }])
    expect(labels(plugins.trayGroups())).toEqual(['a:A updated', 'b:B'])
    trays[1]?.clear()
    expect(labels(plugins.trayGroups())).toEqual(['a:A updated'])
  })

  it('calls the item click callback', async () => {
    const click = vi.fn()
    const { plugins } = await registered([
      plugin('a', [], ({ tray }) => tray.set([{ label: 'Go', click }]))
    ])
    plugins.trayGroups()[0]?.items[0]?.click()
    expect(click).toHaveBeenCalledOnce()
  })

  it('logs a click callback that throws, naming the plugin, instead of letting it escape', async () => {
    const failure = new Error('boom')
    const { plugins, log } = await registered([
      plugin('a', [], ({ tray }) =>
        tray.set([
          {
            label: 'Go',
            click: () => {
              throw failure
            }
          }
        ])
      )
    ])
    expect(() => plugins.trayGroups()[0]?.items[0]?.click()).not.toThrow()
    expect(log.error).toHaveBeenCalledWith('[plugins] "a" failed to handle a tray click', failure)
  })

  it('shows the items as they were set, even if the plugin mutates its array later', async () => {
    const items = [{ label: 'A', click: () => {} }]
    const { plugins } = await registered([plugin('a', [], ({ tray }) => tray.set(items))])
    items.push({ label: 'sneaky', click: () => {} })
    items[0]!.label = 'renamed'
    expect(labels(plugins.trayGroups())).toEqual(['a:A'])
  })

  it('notifies tray change listeners on every set and clear, also after startup', async () => {
    let tray: DesktopMainContext['tray'] | undefined
    const { plugins } = await registered([plugin('a', [], (ctx) => void (tray = ctx.tray))])
    const listener = vi.fn()
    plugins.onTrayChange(listener)
    tray?.set([{ label: 'A', click: () => {} }])
    tray?.clear()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('keeps the tray items of a plugin set during registration', async () => {
    const { plugins } = await registered([
      plugin('a', [], ({ tray }) => tray.set([{ label: 'A', click: () => {} }]))
    ])
    const listener = vi.fn()
    plugins.onTrayChange(listener)
    expect(labels(plugins.trayGroups())).toEqual(['a:A'])
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('registerPluginContributions: tray title', () => {
  it('shows no title until a plugin sets one', async () => {
    const { plugins } = await registered([plugin('a', [], () => {})])
    expect(plugins.trayTitle()).toBe('')
  })

  it("joins the plugins' titles in manifest order, leaving out empty ones", async () => {
    const trays: DesktopMainContext['tray'][] = []
    const { plugins } = await registered([
      plugin('a', [], ({ tray }) => void trays.push(tray)),
      plugin('b', [], ({ tray }) => void trays.push(tray)),
      plugin('c', [], ({ tray }) => void trays.push(tray))
    ])
    trays[2]?.setTitle('Focus 25m')
    trays[0]?.setTitle('Standup 12m')
    expect(plugins.trayTitle()).toBe('Standup 12m · Focus 25m')
    trays[0]?.setTitle('')
    expect(plugins.trayTitle()).toBe('Focus 25m')
    trays[1]?.setTitle('   ')
    expect(plugins.trayTitle()).toBe('Focus 25m')
  })

  it('notifies title listeners on every change, not the menu listeners', async () => {
    let tray: DesktopMainContext['tray'] | undefined
    const { plugins } = await registered([plugin('a', [], (ctx) => void (tray = ctx.tray))])
    const title = vi.fn()
    const menu = vi.fn()
    plugins.onTrayTitleChange(title)
    plugins.onTrayChange(menu)
    tray?.setTitle('3m')
    tray?.setTitle('2m')
    expect(title).toHaveBeenCalledTimes(2)
    expect(menu).not.toHaveBeenCalled()
  })

  it('refuses a title that is not one short line, naming the plugin and keeping the last one', async () => {
    let tray: DesktopMainContext['tray'] | undefined
    const { plugins } = await registered([plugin('a', [], (ctx) => void (tray = ctx.tray))])
    tray?.setTitle('3m')
    expect(() => tray?.setTitle('a\nb')).toThrow('Plugin "a": Tray title must be one line')
    expect(() => tray?.setTitle(7 as never)).toThrow('Plugin "a": Tray title must be a string')
    expect(plugins.trayTitle()).toBe('3m')
  })
})

describe('registerPluginContributions: badge', () => {
  it('shows nothing until a plugin sets a count', async () => {
    const { plugins } = await registered([plugin('a', [], () => {})])
    expect(plugins.badgeCount()).toBe(0)
  })

  it("adds up every plugin's count, each plugin setting and clearing its own", async () => {
    const badges: DesktopMainContext['badge'][] = []
    const { plugins } = await registered([
      plugin('a', [], ({ badge }) => void badges.push(badge)),
      plugin('b', [], ({ badge }) => void badges.push(badge))
    ])
    const changes = vi.fn()
    plugins.onBadgeChange(changes)

    badges[0]?.set(2)
    badges[1]?.set(3)
    expect(plugins.badgeCount()).toBe(5)
    badges[0]?.set(1)
    expect(plugins.badgeCount()).toBe(4)
    badges[1]?.clear()
    expect(plugins.badgeCount()).toBe(1)
    expect(changes).toHaveBeenCalledTimes(4)
  })

  it('refuses a count that is not a non-negative integer, naming the plugin', async () => {
    const badges: DesktopMainContext['badge'][] = []
    const { plugins } = await registered([plugin('a', [], ({ badge }) => void badges.push(badge))])

    expect(() => badges[0]?.set(-2)).toThrow(
      'Plugin "a": Badge count must be a non-negative integer, got -2.'
    )
    expect(plugins.badgeCount()).toBe(0)
  })
})

describe('registerPluginContributions: alerts', () => {
  const fakeAlerts = (): { open: Mock; update: Mock; close: Mock } => ({
    open: vi.fn(),
    update: vi.fn(),
    close: vi.fn()
  })

  it('hands each plugin the alert window of its own id, usable after registration', async () => {
    const { ipcMain, guard } = setup()
    const byId = new Map([
      ['a', fakeAlerts()],
      ['b', fakeAlerts()]
    ])
    const contexts: DesktopMainContext[] = []
    await registerPluginContributions({
      contributions: [
        plugin('a', [], (ctx) => void contexts.push(ctx)),
        plugin('b', [], (ctx) => void contexts.push(ctx))
      ],
      ipcMain,
      guard,
      servicesFor: (id) => ({ alerts: byId.get(id)! })
    })
    contexts[1]?.alerts.open('/b/alert', { n: 1 })
    contexts[1]?.alerts.update({ n: 2 })
    contexts[0]?.alerts.close()
    expect(byId.get('b')?.open).toHaveBeenCalledWith('/b/alert', { n: 1 })
    expect(byId.get('b')?.update).toHaveBeenCalledWith({ n: 2 })
    expect(byId.get('a')?.close).toHaveBeenCalledOnce()
    expect(byId.get('a')?.open).not.toHaveBeenCalled()
  })

  it('refuses alerts in a host without alert windows, naming the plugin', async () => {
    let alerts: DesktopMainContext['alerts'] | undefined
    await registered([plugin('a', [], (ctx) => void (alerts = ctx.alerts))])
    expect(() => alerts?.open('/a/alert', {})).toThrow(
      'Plugin "a": alert windows are not available in this host.'
    )
  })
})

describe('registerPluginContributions: push', () => {
  async function contextsWith(
    servicesFor: RegisterPluginsOptions<TestEvent>['servicesFor']
  ): Promise<Map<string, DesktopMainContext>> {
    const { ipcMain, guard } = setup()
    const contexts = new Map<string, DesktopMainContext>()
    await registerPluginContributions({
      contributions: [
        plugin('a', ['plugin:a:event'], (ctx) => void contexts.set('a', ctx)),
        plugin('b', ['plugin:b:event'], (ctx) => void contexts.set('b', ctx))
      ],
      ipcMain,
      guard,
      servicesFor
    })
    return contexts
  }

  it("hands a push on a declared channel to the host's push of the plugin's own id, after registration", async () => {
    const byId = new Map([
      ['a', vi.fn()],
      ['b', vi.fn()]
    ])
    const contexts = await contextsWith((id) => ({ push: byId.get(id)! }))

    contexts.get('b')!.push('plugin:b:event', { n: 1 })
    expect(byId.get('b')).toHaveBeenCalledExactlyOnceWith('plugin:b:event', { n: 1 })
    expect(byId.get('a')).not.toHaveBeenCalled()
  })

  it.each(['plugin:b:event', 'plugin:a:other', 'desktop:alert-data', 'plugin:a:event '])(
    'refuses a push on %j, which the plugin did not declare, naming the plugin',
    async (channel) => {
      const push = vi.fn()
      const contexts = await contextsWith(() => ({ push }))

      expect(() => contexts.get('a')!.push(channel, {})).toThrow(
        `Plugin "a" tried to push on undeclared channel "${channel}". ` +
          'Declare it in the plugin `main.channels` option.'
      )
      expect(push).not.toHaveBeenCalled()
    }
  )

  it('refuses a push in a host without a push channel, naming the plugin', async () => {
    const contexts = await contextsWith(() => ({}))
    expect(() => contexts.get('a')!.push('plugin:a:event', {})).toThrow(
      'Plugin "a": the push channel is not available in this host.'
    )
  })
})

describe('registerPluginContributions: openExternal', () => {
  async function contextWith(
    openExternal: (url: string) => Promise<void>
  ): Promise<DesktopMainContext> {
    const { ipcMain, guard } = setup()
    let ctx: DesktopMainContext | undefined
    await registerPluginContributions({
      contributions: [plugin('calendar', [], (c) => void (ctx = c))],
      ipcMain,
      guard,
      servicesFor: () => ({ openExternal })
    })
    return ctx!
  }

  it.each(['https://meet.google.com/abc-defg-hij', 'http://example.com/join'])(
    'opens %s in the system browser, also after registration',
    async (url) => {
      const openExternal = vi.fn(async () => {})
      const ctx = await contextWith(openExternal)
      await expect(ctx.openExternal(url)).resolves.toBeUndefined()
      expect(openExternal).toHaveBeenCalledWith(url)
    }
  )

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'not a url', ''])(
    'rejects %j without opening anything, naming the plugin',
    async (url) => {
      const openExternal = vi.fn(async () => {})
      const ctx = await contextWith(openExternal)
      await expect(ctx.openExternal(url)).rejects.toThrow(
        /^Plugin "calendar": openExternal only opens http\(s\) URLs/
      )
      expect(openExternal).not.toHaveBeenCalled()
    }
  )

  it('rejects when the browser cannot be opened', async () => {
    const ctx = await contextWith(async () => {
      throw new Error('no browser')
    })
    await expect(ctx.openExternal('https://example.com')).rejects.toThrow('no browser')
  })
})

describe('registerPluginContributions: notify', () => {
  async function contextWith(
    services: { notify?: PluginServices['notify'] } = {},
    log = { error: vi.fn() }
  ): Promise<DesktopMainContext> {
    const { ipcMain, guard } = setup()
    let ctx: DesktopMainContext | undefined
    await registerPluginContributions({
      contributions: [plugin('jira', [], (c) => void (ctx = c))],
      ipcMain,
      guard,
      log,
      servicesFor: () => services
    })
    return ctx!
  }

  it('shows the notification through the host and reports whether it was shown', async () => {
    const notify = vi.fn(() => true)
    const ctx = await contextWith({ notify })
    expect(ctx.notify({ title: 'New ticket', body: 'ABC-1' })).toBe(true)
    expect(notify).toHaveBeenCalledWith({ title: 'New ticket', body: 'ABC-1', onClick: undefined })
  })

  it('reports false, showing nothing, in a host without notifications', async () => {
    const ctx = await contextWith()
    expect(ctx.notify({ title: 'New ticket' })).toBe(false)
  })

  it('throws for an empty title, naming the plugin, without reaching the host', async () => {
    const notify = vi.fn(() => true)
    const ctx = await contextWith({ notify })
    expect(() => ctx.notify({ title: '' })).toThrow(
      'Plugin "jira": Notification title must be a non-empty string'
    )
    expect(notify).not.toHaveBeenCalled()
  })

  it('runs the click handler, logging a failure with the plugin id', async () => {
    let click: (() => void) | undefined
    const log = { error: vi.fn() }
    const ctx = await contextWith(
      {
        notify: (notification) => {
          click = notification.onClick
          return true
        }
      },
      log
    )
    const error = new Error('no browser')
    ctx.notify({ title: 'New ticket', onClick: async () => Promise.reject(error) })
    click!()
    await vi.waitFor(() =>
      expect(log.error).toHaveBeenCalledWith(
        '[plugins] "jira" failed to handle a notification click',
        error
      )
    )
  })
})

describe('registerPluginContributions: sign-in and secrets', () => {
  const PROVIDER: DesktopSignInProvider = {
    authorizationEndpoint: 'https://accounts.example.com/auth',
    tokenEndpoint: 'https://oauth2.example.com/token',
    clientId: 'client',
    scopes: ['openid']
  }

  /** Registers plugins `a` and `b`, keeping each one's context to use after registration. */
  async function registerTwo(
    servicesFor?: (pluginId: string) => Partial<PluginServices>
  ): Promise<Map<string, DesktopMainContext>> {
    const { ipcMain, guard } = setup()
    const contexts = new Map<string, DesktopMainContext>()
    await registerPluginContributions({
      contributions: ['a', 'b'].map((id) => plugin(id, [], (ctx) => void contexts.set(id, ctx))),
      ipcMain,
      guard,
      servicesFor
    })
    return contexts
  }

  it("binds secrets to each plugin's own namespace, usable after registration", async () => {
    const stores = new Map<string, Map<string, string>>()
    const secrets = vi.fn((pluginId: string): DesktopSecrets => {
      const values = stores.get(pluginId) ?? new Map<string, string>()
      stores.set(pluginId, values)
      return {
        get: async (key) => values.get(key),
        set: async (key, value) => void values.set(key, value),
        delete: async (key) => void values.delete(key)
      }
    })
    const contexts = await registerTwo((id) => ({ secrets: secrets(id) }))

    await contexts.get('a')!.secrets.set('session', 'a-tokens')

    expect(secrets.mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
    await expect(contexts.get('a')!.secrets.get('session')).resolves.toBe('a-tokens')
    await expect(contexts.get('b')!.secrets.get('session')).resolves.toBeUndefined()
  })

  it("binds storage to each plugin's own namespace, usable after registration", async () => {
    const stores = new Map<string, Map<string, unknown>>()
    const storage = vi.fn((pluginId: string): DesktopStorage => {
      const values = stores.get(pluginId) ?? new Map<string, unknown>()
      stores.set(pluginId, values)
      return {
        get: async (key) => values.get(key),
        set: async (key, value) => void values.set(key, value),
        delete: async (key) => void values.delete(key)
      }
    })
    const contexts = await registerTwo((id) => ({ storage: storage(id) }))

    await contexts.get('a')!.storage.set('handled', { standup: 1 })

    expect(storage.mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
    await expect(contexts.get('a')!.storage.get('handled')).resolves.toEqual({ standup: 1 })
    await expect(contexts.get('b')!.storage.get('handled')).resolves.toBeUndefined()
  })

  it('tells each plugin whether it is seeded, not seeded by default', async () => {
    const contexts = await registerTwo((id) => (id === 'a' ? { devSeed: true } : {}))

    expect(contexts.get('a')!.devSeed).toBe(true)
    expect(contexts.get('b')!.devSeed).toBe(false)
  })

  it("hands signIn to the host's sign-in capability, usable after registration", async () => {
    const signIn = vi.fn(async () => ({ accessToken: 'access' }))
    const contexts = await registerTwo(() => ({ signIn }))

    await expect(contexts.get('b')!.signIn(PROVIDER)).resolves.toEqual({ accessToken: 'access' })
    expect(signIn).toHaveBeenCalledWith(PROVIDER, undefined)
  })

  it("passes the plugin's cancel signal on to the host's sign-in", async () => {
    const signIn = vi.fn(async () => ({ accessToken: 'access' }))
    const contexts = await registerTwo(() => ({ signIn }))
    const { signal } = new AbortController()

    await contexts.get('a')!.signIn(PROVIDER, { signal })
    expect(signIn).toHaveBeenCalledWith(PROVIDER, { signal })
  })

  it('rejects signIn and secrets when the host provides neither', async () => {
    const contexts = await registerTwo()
    const ctx = contexts.get('a')!

    await expect(ctx.signIn(PROVIDER)).rejects.toThrow('Sign-in is not available in this host.')
    await expect(ctx.secrets.get('session')).rejects.toThrow(
      'The secret store is not available in this host.'
    )
  })

  it('rejects storage calls when the host provides no storage', async () => {
    const ctx = (await registerTwo()).get('a')!

    await expect(ctx.storage.get('handled')).rejects.toThrow(
      'Plugin storage is not available in this host.'
    )
    await expect(ctx.storage.set('handled', {})).rejects.toThrow(
      'Plugin storage is not available in this host.'
    )
  })
})

describe('registerPluginContributions: data directory and folder picker', () => {
  /** Registers `ids`, keeping each one's context to use after registration. */
  async function registerAll(
    ids: string[],
    servicesFor?: (pluginId: string) => Partial<PluginServices>,
    register: DesktopMainRegister = () => {}
  ): Promise<Map<string, DesktopMainContext>> {
    const { ipcMain, guard } = setup()
    const contexts = new Map<string, DesktopMainContext>()
    await registerPluginContributions({
      contributions: ids.map((id) =>
        plugin(id, [], async (ctx) => {
          contexts.set(id, ctx)
          await register(ctx)
        })
      ),
      ipcMain,
      guard,
      servicesFor
    })
    return contexts
  }

  it('gives each plugin its own data directory, created before its register runs', async () => {
    const created: string[] = []
    const seenAtRegister: [string, string[]][] = []
    const contexts = await registerAll(
      ['a', 'b'],
      (id) => ({
        dataDirectory: async () => {
          created.push(id)
          return `/data/plugin-data/${id}`
        }
      }),
      (ctx) => void seenAtRegister.push([ctx.dataDirectory, [...created]])
    )

    expect(seenAtRegister).toEqual([
      ['/data/plugin-data/a', ['a']],
      ['/data/plugin-data/b', ['a', 'b']]
    ])
    expect(contexts.get('a')!.dataDirectory).toBe('/data/plugin-data/a')
    expect(contexts.get('b')!.dataDirectory).toBe('/data/plugin-data/b')
  })

  it('fails the registration, naming the plugin, when its data directory cannot be created', async () => {
    const { ipcMain, guard } = setup()
    const later = vi.fn()

    const result = registerPluginContributions({
      contributions: [plugin('a', [], () => {}), plugin('b', [], later)],
      ipcMain,
      guard,
      servicesFor: () => ({
        dataDirectory: () => Promise.reject(new Error('EACCES: permission denied'))
      })
    })

    await expect(result).rejects.toThrow(
      'Plugin "a" failed to register its main-process handlers: EACCES: permission denied'
    )
    expect(later).not.toHaveBeenCalled()
  })

  it('throws when the plugin reads its data directory and the host provides none', async () => {
    const ctx = (await registerAll(['a'])).get('a')!

    expect(() => ctx.dataDirectory).toThrow(
      'Plugin "a": the plugin data directory is not available in this host.'
    )
  })

  it("hands pickFolder to the host's folder picker, usable after registration", async () => {
    const pickFolder = vi.fn(async () => '/Users/me/projects/app')
    const ctx = (await registerAll(['a'], () => ({ pickFolder }))).get('a')!

    await expect(ctx.pickFolder({ title: 'Link a folder' })).resolves.toBe('/Users/me/projects/app')
    expect(pickFolder).toHaveBeenCalledWith({ title: 'Link a folder' })
  })

  it('resolves pickFolder with nothing when the user cancels', async () => {
    const ctx = (await registerAll(['a'], () => ({ pickFolder: async () => undefined }))).get('a')!

    await expect(ctx.pickFolder()).resolves.toBeUndefined()
  })

  it('rejects pickFolder when the host provides no folder picker', async () => {
    const ctx = (await registerAll(['a'])).get('a')!

    await expect(ctx.pickFolder()).rejects.toThrow(
      'The folder picker is not available in this host.'
    )
  })
})
