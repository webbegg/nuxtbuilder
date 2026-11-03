import { join } from 'node:path'
import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  closeWithTimeout,
  createQuitHandler,
  describeStartupError,
  resolveNuxtEntry,
  resolveNuxtUrl,
  startNuxtServer,
  waitForDevServer,
  type NuxtServer,
  type ShutdownPart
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

  it('falls back to the app package output when unpackaged', () => {
    // appPath is the app package that owns electron.vite.config.ts, whatever its location.
    const entry = resolveNuxtEntry({
      isPackaged: false,
      resourcesPath: '/res',
      appPath: '/work/my-app',
      env: {}
    })
    expect(entry).toBe(join('/work/my-app', '.output', 'server', 'index.mjs'))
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

  it('tells the developer where to run the build when start() is missing', async () => {
    await expect(
      startNuxtServer({ entry: '/x/index.mjs', importer: async () => ({ default: {} }) })
    ).rejects.toThrow('run `pnpm build:nuxt` in the app package')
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

  it('closes a server that finishes starting after the timeout', async () => {
    const close = vi.fn(async () => {})
    let finishStart!: (server: NuxtServer) => void
    const start = (): Promise<NuxtServer> => new Promise((resolve) => (finishStart = resolve))

    await expect(
      startNuxtServer({ entry: '/x/index.mjs', timeoutMs: 20, importer: async () => ({ start }) })
    ).rejects.toThrow(/timed out/i)

    finishStart({ url: 'http://127.0.0.1:6000', close })
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce())
  })

  it('ignores a start() that fails after the timeout', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      let failStart!: (error: Error) => void
      const start = (): Promise<NuxtServer> => new Promise((_, reject) => (failStart = reject))

      await expect(
        startNuxtServer({ entry: '/x/index.mjs', timeoutMs: 20, importer: async () => ({ start }) })
      ).rejects.toThrow(/timed out/i)

      failStart(new Error('EADDRINUSE'))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })
})

describe('resolveNuxtUrl', () => {
  const base = { isPackaged: false, resourcesPath: '/r', appPath: '/a/packages/electron' }

  const up = vi.fn(async () => new Response('ok'))

  it('returns the dev url with a no-op close and starts nothing', async () => {
    const importer = vi.fn()
    const server = await resolveNuxtUrl({ ...base, isDev: true, env: {}, importer, fetch: up })
    expect(server.url).toBe('http://localhost:3000')
    await expect(server.close()).resolves.toBeUndefined()
    expect(importer).not.toHaveBeenCalled()
  })

  it('honors NUXT_DEV_URL in dev', async () => {
    const fetch = vi.fn(async () => new Response('ok'))
    const server = await resolveNuxtUrl({
      ...base,
      isDev: true,
      env: { NUXT_DEV_URL: 'http://localhost:4000' },
      fetch
    })
    expect(server.url).toBe('http://localhost:4000')
    expect(fetch).toHaveBeenCalledWith('http://localhost:4000', expect.anything())
  })

  it('rejects in dev when the dev server never answers', async () => {
    const down = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(
      resolveNuxtUrl({
        ...base,
        isDev: true,
        env: {},
        fetch: down,
        devTimeoutMs: 30,
        devIntervalMs: 5
      })
    ).rejects.toThrow(/not reachable at http:\/\/localhost:3000/)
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
  const part = (name: string, close: () => Promise<void>): ShutdownPart => ({ name, close })
  const hang = (): Promise<void> => new Promise(() => {})

  it('resolves "closed" when every part closes in time', async () => {
    expect(await closeWithTimeout([part('the Nuxt server', async () => {})], 1000, log())).toBe(
      'closed'
    )
  })

  it('resolves "timeout" and logs, naming only the parts that did not close in time', async () => {
    const l = log()
    const parts = [part('the Nuxt server', async () => {}), part('the plugin stop hooks', hang)]
    expect(await closeWithTimeout(parts, 30, l)).toBe('timeout')
    expect(l.error).toHaveBeenCalledOnce()
    expect(l.error).toHaveBeenCalledWith(
      '[shutdown] did not close cleanly',
      expect.objectContaining({
        message: 'Timed out after 30ms waiting for the plugin stop hooks to close'
      })
    )
  })

  it('names every part still closing when several time out', async () => {
    const l = log()
    const parts = [part('the Nuxt server', hang), part('the plugin stop hooks', hang)]
    await closeWithTimeout(parts, 30, l)
    expect(l.error.mock.calls[0]![1]).toMatchObject({
      message: 'Timed out after 30ms waiting for the Nuxt server and the plugin stop hooks to close'
    })
  })

  it('resolves "error" and logs, naming the part, when one rejects', async () => {
    const l = log()
    const failure = new Error('x')
    const result = await closeWithTimeout(
      [part('the Nuxt server', () => Promise.reject(failure))],
      1000,
      l
    )
    expect(result).toBe('error')
    expect(l.error).toHaveBeenCalledWith('[shutdown] the Nuxt server failed to close', failure)
  })

  it('reports "error" for a close failure whose message looks like a timeout', async () => {
    const failure = (): Promise<void> =>
      Promise.reject(new Error('Timed out talking to the database'))
    expect(await closeWithTimeout([part('the Nuxt server', failure)], 1000, log())).toBe('error')
  })

  it('does not leave the timer pending after a fast close', async () => {
    vi.useFakeTimers()
    try {
      await closeWithTimeout([part('the Nuxt server', async () => {})], 5000, log())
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
    const handler = createQuitHandler({
      close: [{ name: 'the app', close }],
      quit,
      timeoutMs: 1000,
      log: silent
    })

    const first = event()
    handler(first)
    expect(first.preventDefault).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce())
    expect(order).toEqual(['close', 'quit'])
  })

  it('lets the quit it triggered pass through', async () => {
    const quit = vi.fn()
    const handler = createQuitHandler({
      close: [{ name: 'the app', close: async () => {} }],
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
    const handler = createQuitHandler({
      close: [{ name: 'the app', close }],
      quit,
      timeoutMs: 1000,
      log: silent
    })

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
      close: [{ name: 'the app', close: () => new Promise(() => {}) }],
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
    expect(content).toContain('The Nuxt server failed to start.')
  })

  it('stringifies non-Error values', () => {
    expect(describeStartupError('boom').content).toContain('boom')
  })
})

describe('waitForDevServer', () => {
  it('resolves as soon as the server answers, whatever the status', async () => {
    const fetch = vi.fn(async () => new Response('missing', { status: 404 }))
    await expect(waitForDevServer('http://localhost:3000', { fetch })).resolves.toBeUndefined()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('keeps polling while the server is still starting', async () => {
    let calls = 0
    const fetch = vi.fn(async () => {
      calls += 1
      if (calls < 3) throw new TypeError('fetch failed')
      return new Response('ok')
    })
    await waitForDevServer('http://localhost:3000', { fetch, timeoutMs: 1000, intervalMs: 5 })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('rejects with a hint to start nuxt dev after the timeout', async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError('fetch failed')
    })
    const error = await waitForDevServer('http://localhost:3000', {
      fetch,
      timeoutMs: 30,
      intervalMs: 5
    }).catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('not reachable at http://localhost:3000')
    expect((error as Error).message).toContain('`pnpm dev:nuxt` in the app package')
    expect((error as Error).message).toContain('NUXT_DEV_URL')
  })

  it('aborts a request that hangs so the timeout still applies', async () => {
    const fetch = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        })
    )
    await expect(
      waitForDevServer('http://localhost:3000', { fetch, timeoutMs: 50, intervalMs: 5 })
    ).rejects.toThrow(/not reachable/)
  })
})
