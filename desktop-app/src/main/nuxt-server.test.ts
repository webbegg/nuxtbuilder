import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  describeStartupError,
  findFreePort,
  resolveNuxtEntry,
  resolveNuxtUrl,
  startNuxtServer,
  waitForServer
} from './nuxt-server'

const servers: Server[] = []

function listen(port = 0): Promise<{ server: Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = createServer((_, res) => res.end('ok'))
    servers.push(server)
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      resolve({ server, port: (server.address() as { port: number }).port })
    })
  })
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((s) => new Promise<void>((r) => (s.listening ? s.close(() => r()) : r())))
  )
})

describe('findFreePort', () => {
  it('returns a port that can be bound on 127.0.0.1', async () => {
    const port = await findFreePort()
    expect(port).toBeGreaterThan(0)
    const { port: bound } = await listen(port)
    expect(bound).toBe(port)
  })
})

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

describe('waitForServer', () => {
  it('resolves once the server answers', async () => {
    const { port } = await listen()
    await expect(waitForServer(`http://127.0.0.1:${port}`, 2000)).resolves.toBeUndefined()
  })

  it('waits for a server that starts late', async () => {
    const port = await findFreePort()
    setTimeout(() => void listen(port), 200)
    await expect(waitForServer(`http://127.0.0.1:${port}`, 3000, 50)).resolves.toBeUndefined()
  })

  it('rejects after the timeout when nothing listens', async () => {
    const port = await findFreePort()
    await expect(waitForServer(`http://127.0.0.1:${port}`, 300, 50)).rejects.toThrow(/timed out/i)
  })
})

describe('startNuxtServer', () => {
  it('sets loopback env before importing the entry and returns the url', async () => {
    const env: NodeJS.ProcessEnv = {}
    let seen: { host?: string; port?: string; spec?: string } = {}
    const importer = vi.fn(async (spec: string) => {
      seen = { host: env.NITRO_HOST, port: env.NITRO_PORT, spec }
      await listen(Number(env.NITRO_PORT))
    })

    const url = await startNuxtServer({ entry: '/x/server/index.mjs', env, importer })

    expect(seen.host).toBe('127.0.0.1')
    expect(seen.spec).toBe('file:///x/server/index.mjs')
    expect(url).toBe(`http://127.0.0.1:${seen.port}`)
  })

  it('propagates importer failures', async () => {
    await expect(
      startNuxtServer({
        entry: '/x/index.mjs',
        env: {},
        importer: async () => {
          throw new Error('boom')
        }
      })
    ).rejects.toThrow('boom')
  })
})

describe('resolveNuxtUrl', () => {
  const base = { isPackaged: false, resourcesPath: '/r', appPath: '/a/desktop-app' }

  it('returns the dev url without starting a server', async () => {
    const importer = vi.fn()
    const url = await resolveNuxtUrl({ ...base, isDev: true, env: {}, importer })
    expect(url).toBe('http://localhost:3000')
    expect(importer).not.toHaveBeenCalled()
  })

  it('honors NUXT_DEV_URL in dev', async () => {
    const url = await resolveNuxtUrl({
      ...base,
      isDev: true,
      env: { NUXT_DEV_URL: 'http://localhost:4000' }
    })
    expect(url).toBe('http://localhost:4000')
  })

  it('starts the embedded server when not in dev', async () => {
    const env: NodeJS.ProcessEnv = {}
    const importer = vi.fn(async () => {
      await listen(Number(env.NITRO_PORT))
    })
    const url = await resolveNuxtUrl({ ...base, isDev: false, env, importer })
    expect(url).toBe(`http://127.0.0.1:${env.NITRO_PORT}`)
    expect(importer).toHaveBeenCalledOnce()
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
