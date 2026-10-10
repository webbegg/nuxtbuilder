import { Server } from 'node:http'
import type { RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface RunningServer {
  url: string
  close(): Promise<void>
}

export interface StartServerOptions {
  listener: RequestListener
  host: string
  port: number
  /**
   * Runs after the server stopped listening and all connections were dropped,
   * and also when listening fails, so the app can release what it set up.
   */
  onClose: () => Promise<void>
  /** Called before listening so callers can attach handlers (e.g. websocket upgrade). */
  setup?: (server: Server) => void
}

/**
 * Plain `node:http` server lifecycle, free of Nitro imports so it is unit
 * testable. It never installs process-wide handlers: the caller owns shutdown.
 */
export function startServer({ listener, host, port, onClose, setup }: StartServerOptions): Promise<RunningServer> {
  const server = new Server(listener)
  setup?.(server)

  return new Promise((resolve, reject) => {
    const fail = (error: Error): void => {
      // Clean up best-effort, but always report the listen error itself.
      onClose().catch(() => {}).finally(() => reject(error))
    }
    server.once('error', fail)
    server.listen({ host, port }, () => {
      server.off('error', fail)
      const address = server.address() as AddressInfo
      const url = `http://${host}:${address.port}`

      let closing: Promise<void> | undefined
      const close = (): Promise<void> => {
        closing ??= (async () => {
          await new Promise<void>((done) => {
            server.close(() => done())
            server.closeAllConnections()
          })
          await onClose()
          console.log('[nuxt] server closed')
        })()
        return closing
      }
      resolve({ url, close })
    })
  })
}
