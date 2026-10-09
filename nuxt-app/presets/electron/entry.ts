import '#nitro-internal-pollyfills'
import { Server } from 'node:http'
import wsAdapter from 'crossws/adapters/node'
import { toNodeListener } from 'h3'
import { useNitroApp } from 'nitropack/runtime'
import { startScheduleRunner } from 'nitropack/runtime/internal'

export interface StartOptions {
  host: string
  port: number
}

export interface RunningServer {
  url: string
  close(): Promise<void>
}

/**
 * Entry of the `electron` preset. Unlike the default `node-server` entry it
 * never listens on import and installs no process-wide handlers
 * (`setupGracefulShutdown`, `trapUnhandledNodeErrors`): the host process owns
 * the server lifecycle and calls `close()` itself.
 */
export function start({ host, port }: StartOptions): Promise<RunningServer> {
  const nitroApp = useNitroApp()
  const server = new Server(toNodeListener(nitroApp.h3App))

  if (import.meta._websocket) {
    const { handleUpgrade } = wsAdapter(nitroApp.h3App.websocket)
    server.on('upgrade', handleUpgrade)
  }
  if (import.meta._tasks) {
    startScheduleRunner()
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host, port }, () => {
      server.off('error', reject)
      const address = server.address() as { port: number }
      const url = `http://${host}:${address.port}`

      let closing: Promise<void> | undefined
      const close = (): Promise<void> => {
        closing ??= (async () => {
          await new Promise<void>((done) => {
            server.close(() => done())
            server.closeAllConnections()
          })
          await nitroApp.hooks.callHook('close')
          console.log('[nuxt] server closed')
        })()
        return closing
      }
      resolve({ url, close })
    })
  })
}
