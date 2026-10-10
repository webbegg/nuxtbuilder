import { describe, expect, it, vi, type Mock } from 'vitest'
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
): PluginContribution => ({ id, channels, register })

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
