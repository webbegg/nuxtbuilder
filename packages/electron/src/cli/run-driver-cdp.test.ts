import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import path from 'node:path'
import vm from 'node:vm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The `nuxtbuilder-run` bin against a fake renderer: an HTTP + WebSocket server that speaks just
// enough of the Chrome DevTools Protocol (`/json/list`, `Runtime.evaluate`) and evaluates the
// driver's expressions in a vm context shaped like a Nuxt page that is still loading.
const BIN = path.resolve(import.meta.dirname, '../../bin/nuxtbuilder-run.mjs')
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

interface FakePage {
  url: string
  close: () => Promise<void>
}

// Nuxt sets `#__nuxt.__vue_app__` when the app mounts; before that the element (from the SSR
// HTML) exists without it. `mountAfterMs` is how long the page takes to mount after it is up.
async function startFakeNuxtPage(mountAfterMs: number): Promise<FakePage> {
  const startedAt = Date.now()
  const location = { href: '' }
  const router = {
    push: async (route: string) => {
      location.href = new URL(route, location.href).href
    }
  }
  const app = { config: { globalProperties: { $router: router } } }
  const element = {
    get __vue_app__() {
      return Date.now() - startedAt >= mountAfterMs ? app : undefined
    }
  }
  const context = vm.createContext({
    location,
    document: { querySelector: (sel: string) => (sel === '#__nuxt' ? element : null) },
    setTimeout,
    Date
  })

  const server = http.createServer((req, res) => {
    if (req.url === '/json/list') {
      const { port } = server.address() as AddressInfo
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify([
          {
            type: 'page',
            title: 'fake',
            url: location.href,
            webSocketDebuggerUrl: `ws://127.0.0.1:${port}/page`
          }
        ])
      )
    } else {
      res.statusCode = 404
      res.end()
    }
  })
  const sockets = new Set<Duplex>()
  server.on('upgrade', (req, socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    const key = req.headers['sec-websocket-key'] as string
    const accept = createHash('sha1')
      .update(key + WS_GUID)
      .digest('base64')
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
    )
    const reply = (payload: unknown): void => {
      const body = Buffer.from(JSON.stringify(payload))
      const header =
        body.length < 126
          ? Buffer.from([0x81, body.length])
          : Buffer.from([0x81, 126, body.length >> 8, body.length & 0xff])
      socket.write(Buffer.concat([header, body]))
    }
    let buffer = Buffer.alloc(0)
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk])
      // Client frames are masked; the driver only sends short text frames.
      for (;;) {
        if (buffer.length < 2) return
        const opcode = buffer[0] & 0x0f
        let length = buffer[1] & 0x7f
        let offset = 2
        if (length === 126) {
          if (buffer.length < 4) return
          length = buffer.readUInt16BE(2)
          offset = 4
        }
        if (buffer.length < offset + 4 + length) return
        const mask = buffer.subarray(offset, offset + 4)
        const data = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length))
        for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4]
        buffer = buffer.subarray(offset + 4 + length)
        if (opcode === 0x8) {
          socket.end(Buffer.from([0x88, 0x00])) // answer the close handshake
          return
        }
        if (opcode !== 0x1) continue // only text frames carry CDP messages
        const msg = JSON.parse(data.toString('utf8'))
        if (msg.method !== 'Runtime.evaluate') {
          reply({ id: msg.id, result: {} })
          continue
        }
        Promise.resolve()
          .then(() => vm.runInContext(msg.params.expression, context))
          .then(
            (value) => reply({ id: msg.id, result: { result: { value } } }),
            (error: Error) =>
              reply({
                id: msg.id,
                result: {
                  result: {},
                  exceptionDetails: { text: 'Uncaught', exception: { description: String(error) } }
                }
              })
          )
      }
    })
    socket.on('error', () => {})
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  location.href = `http://127.0.0.1:${port}/`
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        for (const socket of sockets) socket.destroy() // upgraded sockets are not tracked above
        server.close(() => resolve())
      })
  }
}

function runDriver(
  args: string[],
  env: NodeJS.ProcessEnv
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

describe('nuxtbuilder-run against a renderer that is still mounting', { timeout: 30_000 }, () => {
  let page: FakePage | undefined

  beforeEach(() => {
    page = undefined
  })
  afterEach(async () => {
    await page?.close()
  })

  it('goto waits for the Nuxt app to mount instead of reading config of undefined', async () => {
    page = await startFakeNuxtPage(1500)
    const { port } = new URL(page.url)
    const { status, stdout, stderr } = await runDriver(['goto', '/hello'], {
      NUXT_DEV_URL: page.url,
      CDP_PORT: port
    })
    expect(stderr).not.toContain("reading 'config'")
    expect(status).toBe(0)
    expect(stdout.trim()).toBe(`${page.url}/hello`)
  })
})
