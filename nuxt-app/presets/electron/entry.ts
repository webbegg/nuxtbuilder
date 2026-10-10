import '#nitro-internal-pollyfills'
import wsAdapter from 'crossws/adapters/node'
import { toNodeListener } from 'h3'
import { useNitroApp } from 'nitropack/runtime'
import { startScheduleRunner } from 'nitropack/runtime/internal'
import { startServer } from './server'
import type { RunningServer } from './server'

export type { RunningServer }

export interface StartOptions {
  host: string
  port: number
}

/**
 * Entry of the `electron` preset. Unlike the default `node-server` entry it
 * never listens on import and installs no process-wide handlers
 * (`setupGracefulShutdown`, `trapUnhandledNodeErrors`): the host process owns
 * the server lifecycle and calls `close()` itself.
 */
export async function start({ host, port }: StartOptions): Promise<RunningServer> {
  const nitroApp = useNitroApp()

  const running = await startServer({
    listener: toNodeListener(nitroApp.h3App),
    host,
    port,
    onClose: () => nitroApp.hooks.callHook('close'),
    setup(server) {
      if (import.meta._websocket) {
        const { handleUpgrade } = wsAdapter(nitroApp.h3App.websocket)
        server.on('upgrade', handleUpgrade)
      }
    }
  })

  // Nitro offers no way to stop the scheduled tasks once started, so only start
  // them after listening succeeded: a failed start then leaves nothing running.
  if (import.meta._tasks) {
    startScheduleRunner()
  }

  return running
}
