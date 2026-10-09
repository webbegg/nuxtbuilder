import { join } from 'node:path'
import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  closeWithTimeout,
  createQuitHandler,
  describeStartupError,
  resolveNuxtEntry,
  resolveNuxtUrl,
  startNuxtServer,
  type NuxtServer
} from './nuxt-server'

describe('resolveNuxtEntry', () => {
  it('uses NUXT_OUTPUT_DIR when set', () => {
    const entry = resolveNuxtEntry({
      isPackaged: false,
      resourcesPath: '/res',
      appPath: '/app',
      env: { NUXT_OUTPUT_DIR: '/custom/out' }
    })
    expect(entry).toBe(join('/custom/out', 'server', 'index.mjs'))
  })

  it('uses resources/nuxt when packaged', () => {
    const entry = resolveNuxtEntry({
      isPackaged: true,
      resourcesPath: '/res',
      appPath: '/app',
      env: {}
    })
    expect(entry).toBe(join('/res', 'nuxt', 'server', 'index.mjs'))
  })

  it('falls back to the sibling nuxt-app output when unpackaged', () => {
    const entry = resolveNuxtEntry({
      isPackaged: false,
      resourcesPath: '/res',
      appPath: '/work/desktop-app',
      env: {}
    })
    expect(entry).toBe(join('/work/nuxt-app', '.output', 'server', 'index.mjs'))
  })
})

describe('startNuxtServer', () => {
  it('calls start() on loopback with an OS-assigned port and returns its handle', async () => {
    const close = vi.fn(async () => {})
    const start = vi.fn(async () => ({ url: 'http://127.0.0.1:5555', close }))
    const importer = vi.fn(async () => ({ start }))

    const server = await startNuxtServer({ entry: '/x/server/index.mjs', importer })

    expect(importer).toHaveBeenCalledWith('file:///x/server/index.mjs')
    expect(start).toHaveBeenCalledWith({ host: '127.0.0.1', port: 0 })
    expect(server.url).toBe('http://127.0.0.1:5555')
    await server.close()
    expect(close).toHaveBeenCalledOnce()
  })

  it('does not touch NITRO_HOST/NITRO_PORT', async () => {
    const before = { host: process.env.NITRO_HOST, port: process.env.NITRO_PORT }
    const start = async (): Promise<NuxtServer> => ({
      url: 'http://127.0.0.1:1',
      close: async () => {}
    })
    await startNuxtServer({ entry: '/x/index.mjs', importer: async () => ({ start }) })
    expect({ host: process.env.NITRO_HOST, port: process.env.NITRO_PORT }).toEqual(before)
  })

  it('rejects with a clear error when the entry does not export start()', async () => {
    await expect(
      startNuxtServer({ entry: '/x/index.mjs', importer: async () => ({ default: {} }) })
    ).rejects.toThrow(/does not export a start\(\) function/)
  })

  it('propagates importer failures', async () => {
    await expect(
      startNuxtServer({
        entry: '/x/index.mjs',
        importer: async () => {
          throw new Error('boom')
        }
      })
    ).rejects.toThrow('boom')
  })

  it('propagates start() failures', async () => {
    await expect(
      startNuxtServer({
        entry: '/x/index.mjs',
        importer: async () => ({
          start: async () => {
            throw new Error('EADDRINUSE')
          }
        })
      })
    ).rejects.toThrow('EADDRINUSE')
  })

  it('rejects when start() does not settle within the timeout', async () => {
    await expect(
      startNuxtServer({
        entry: '/x/index.mjs',
        timeoutMs: 50,
        importer: async () => ({ start: () => new Promise(() => {}) })
      })
    ).rejects.toThrow(/timed out/i)
  })
})

describe('resolveNuxtUrl', () => {
  const base = { isPackaged: false, resourcesPath: '/r', appPath: '/a/desktop-app' }

  it('returns the dev url with a no-op close and starts nothing', async () => {
    const importer = vi.fn()
    const server = await resolveNuxtUrl({ ...base, isDev: true, env: {}, importer })
    expect(server.url).toBe('http://localhost:3000')
    await expect(server.close()).resolves.toBeUndefined()
    expect(importer).not.toHaveBeenCalled()
  })

  it('honors NUXT_DEV_URL in dev', async () => {
    const server = await resolveNuxtUrl({
      ...base,
      isDev: true,
      env: { NUXT_DEV_URL: 'http://localhost:4000' }
    })
    expect(server.url).toBe('http://localhost:4000')
  })

  it('starts the embedded server when not in dev', async () => {
    const close = async (): Promise<void> => {}
    const importer = vi.fn(async () => ({
      start: async () => ({ url: 'http://127.0.0.1:6000', close })
    }))
    const server = await resolveNuxtUrl({ ...base, isDev: false, env: {}, importer })
    expect(server.url).toBe('http://127.0.0.1:6000')
    expect(server.close).toBe(close)
    expect(importer).toHaveBeenCalledOnce()
  })
})

describe('closeWithTimeout', () => {
  const log = (): { error: Mock<(...args: unknown[]) => void> } => ({
    error: vi.fn<(...args: unknown[]) => void>()
  })

  it('resolves "closed" when close finishes in time', async () => {
    expect(await closeWithTimeout(async () => {}, 1000, log())).toBe('closed')
  })

  it('resolves "timeout" and logs when close hangs', async () => {
    const l = log()
    expect(await closeWithTimeout(() => new Promise(() => {}), 30, l)).toBe('timeout')
    expect(l.error).toHaveBeenCalledOnce()
  })

  it('resolves "error" and logs when close rejects', async () => {
    const l = log()
    const result = await closeWithTimeout(() => Promise.reject(new Error('x')), 1000, l)
    expect(result).toBe('error')
    expect(l.error).toHaveBeenCalledOnce()
  })

  it('does not leave the timer pending after a fast close', async () => {
    vi.useFakeTimers()
    try {
      await closeWithTimeout(async () => {}, 5000, log())
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('createQuitHandler', () => {
  const silent = { error: vi.fn<(...args: unknown[]) => void>() }
  const event = (): { preventDefault: Mock<() => void> } => ({
    preventDefault: vi.fn<() => void>()
  })

  it('defers the first quit, closes once, then quits', async () => {
    const order: string[] = []
    const close = vi.fn(async () => void order.push('close'))
    const quit = vi.fn(() => void order.push('quit'))
    const handler = createQuitHandler({ close, quit, timeoutMs: 1000, log: silent })

    const first = event()
    handler(first)
    expect(first.preventDefault).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
    expect(order).toEqual(['close', 'quit'])
  })

  it('lets the quit it triggered pass through', async () => {
    const quit = vi.fn()
    const handler = createQuitHandler({
      close: async () => {},
      quit,
      timeoutMs: 1000,
      log: silent
    })
    handler(event())
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())

    const again = event()
    handler(again)
    expect(again.preventDefault).not.toHaveBeenCalled()
    expect(quit).toHaveBeenCalledOnce()
  })

  it('does not close twice when quit is requested again while closing', async () => {
    let release!: () => void
    const close = vi.fn(() => new Promise<void>((r) => (release = r)))
    const quit = vi.fn()
    const handler = createQuitHandler({ close, quit, timeoutMs: 1000, log: silent })

    handler(event())
    const second = event()
    handler(second)
    expect(second.preventDefault).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()

    release()
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
  })

  it('still quits when close hangs past the timeout', async () => {
    const quit = vi.fn()
    const handler = createQuitHandler({
      close: () => new Promise(() => {}),
      quit,
      timeoutMs: 30,
      log: silent
    })
    handler(event())
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
  })
})

describe('describeStartupError', () => {
  it('explains the failure and includes the error message', () => {
    const { title, content } = describeStartupError(new Error('Cannot find module /x/index.mjs'))
    expect(title).toBe('Unable to start the application')
    expect(content).toContain('Cannot find module /x/index.mjs')
    expect(content).toContain('The embedded Nuxt server failed to start.')
  })

  it('stringifies non-Error values', () => {
    expect(describeStartupError('boom').content).toContain('boom')
  })
})
