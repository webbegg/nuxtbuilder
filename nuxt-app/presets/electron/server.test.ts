import { createServer, request } from 'node:http'
import type { IncomingMessage, RequestListener, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startServer } from './server'
import type { RunningServer } from './server'

const HOST = '127.0.0.1'
const SIGNALS = ['uncaughtException', 'unhandledRejection', 'SIGTERM', 'SIGINT'] as const

const ok: RequestListener = (_req, res) => {
  res.end('hello')
}

const running: RunningServer[] = []
const extra: Server[] = []

async function boot(
  overrides: Partial<Parameters<typeof startServer>[0]> = {}
): Promise<RunningServer> {
  const server = await startServer({
    listener: ok,
    host: HOST,
    port: 0,
    onClose: async () => {},
    ...overrides
  })
  running.push(server)
  return server
}

async function occupiedPort(): Promise<number> {
  const blocker = createServer()
  extra.push(blocker)
  await new Promise<void>(done => blocker.listen({ host: HOST, port: 0 }, done))
  return (blocker.address() as AddressInfo).port
}

function get(url: string): Promise<{ status: number, body: string }> {
  return new Promise((resolve, reject) => {
    request(url, { agent: false }, (res: IncomingMessage) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', chunk => (body += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    }).on('error', reject).end()
  })
}

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.allSettled(running.splice(0).map(s => s.close()))
  await Promise.all(extra.splice(0).map(s => new Promise(done => s.close(done))))
})

describe('startServer', () => {
  it('listens on the requested host with a real port and serves the listener', async () => {
    const server = await boot()

    expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:[1-9]\d*$/)
    expect(await get(server.url)).toEqual({ status: 200, body: 'hello' })
  })

  it('rejects when the port is already in use', async () => {
    const blocker = createServer()
    extra.push(blocker)
    await new Promise<void>(done => blocker.listen({ host: HOST, port: 0 }, done))
    const port = (blocker.address() as AddressInfo).port

    await expect(startServer({
      listener: ok,
      host: HOST,
      port,
      onClose: async () => {}
    })).rejects.toMatchObject({ code: 'EADDRINUSE' })
  })

  it('runs onClose once when listening fails, then rejects with the listen error', async () => {
    const port = await occupiedPort()
    const onClose = vi.fn(async () => {})

    await expect(startServer({ listener: ok, host: HOST, port, onClose }))
      .rejects.toMatchObject({ code: 'EADDRINUSE' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('keeps the listen error when onClose also fails', async () => {
    const port = await occupiedPort()
    const onClose = vi.fn(async () => {
      throw new Error('cleanup failed')
    })

    await expect(startServer({ listener: ok, host: HOST, port, onClose }))
      .rejects.toMatchObject({ code: 'EADDRINUSE' })
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('lets setup attach handlers to the server before listening', async () => {
    const listeningAtSetup: boolean[] = []
    const setup = vi.fn((server: Server) => {
      listeningAtSetup.push(server.listening)
    })
    await boot({ setup })

    expect(setup).toHaveBeenCalledOnce()
    expect(listeningAtSetup).toEqual([false])
  })

  it('does not install process-level handlers', async () => {
    const before = SIGNALS.map(name => process.listenerCount(name))
    const server = await boot()
    expect(SIGNALS.map(name => process.listenerCount(name))).toEqual(before)

    await server.close()
    expect(SIGNALS.map(name => process.listenerCount(name))).toEqual(before)
  })
})

describe('close', () => {
  it('stops accepting connections and runs onClose exactly once', async () => {
    const onClose = vi.fn(async () => {})
    const server = await boot({ onClose })
    await get(server.url)

    await server.close()

    await expect(get(server.url)).rejects.toMatchObject({ code: 'ECONNREFUSED' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('is idempotent and returns the same promise', async () => {
    const onClose = vi.fn(async () => {})
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const server = await boot({ onClose })

    const first = server.close()
    const second = server.close()
    await Promise.all([first, second])
    await server.close()

    expect(second).toBe(first)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(log.mock.calls.filter(([m]) => m === '[nuxt] server closed')).toHaveLength(1)
  })

  it('terminates in-flight requests so it resolves promptly', async () => {
    let started!: () => void
    const handlerStarted = new Promise<void>((resolve) => {
      started = resolve
    })
    const server = await boot({ listener: () => started() })

    const pending = get(server.url).catch((error: unknown) => error)
    await handlerStarted

    await expect(Promise.race([
      server.close().then(() => 'closed'),
      new Promise(resolve => setTimeout(resolve, 3000, 'timeout'))
    ])).resolves.toBe('closed')
    expect(await pending).toBeInstanceOf(Error)
  })

  it('terminates idle keep-alive connections', async () => {
    const { Agent } = await import('node:http')
    const agent = new Agent({ keepAlive: true })
    try {
      const server = await boot()
      await new Promise<void>((resolve, reject) => {
        request(server.url, { agent }, (res) => {
          res.resume()
          res.on('end', resolve)
        }).on('error', reject).end()
      })

      await expect(Promise.race([
        server.close().then(() => 'closed'),
        new Promise(resolve => setTimeout(resolve, 3000, 'timeout'))
      ])).resolves.toBe('closed')
    } finally {
      agent.destroy()
    }
  })

  it('propagates an onClose rejection, still stops listening and keeps rejecting', async () => {
    const failure = new Error('close hook failed')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const server = await boot({ onClose: async () => {
      throw failure
    } })

    const first = server.close()
    await expect(first).rejects.toBe(failure)
    await expect(server.close()).rejects.toBe(failure)

    await expect(get(server.url)).rejects.toMatchObject({ code: 'ECONNREFUSED' })
    expect(log).not.toHaveBeenCalledWith('[nuxt] server closed')
  })
})
