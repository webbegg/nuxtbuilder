// Where the remote MCP servers are kept (kit ADR 0014): the list in the plugin's storage, and each
// server's header values in its encrypted secrets, under the server's name. The list never holds a
// value, so no channel can answer one.
import type { DesktopMainContext } from '@nuxtbuilder/kit/main'
import {
  remoteServersFrom,
  savedRemoteServers,
  type RemoteServer,
  type RemoteServerSave
} from './remote-servers'
import type { RemoteServerConnection } from './remote-tools'

/** The `storage` key of the list of servers. */
export const REMOTE_SERVERS_KEY = 'remote-servers'

/** The `secrets` key of the header values of the server named `name`. */
export const remoteHeadersSecret = (name: string): string => `remote-server-headers:${name}`

export interface RemoteServerStore {
  list(): Promise<RemoteServer[]>
  /** Saves a checked `RemoteServerSave`; answers the list. */
  save(server: RemoteServerSave): Promise<RemoteServer[]>
  /** Removes the server named `name` and its header values, if any; answers the list. */
  remove(name: string): Promise<RemoteServer[]>
  /**
   * Each saved server with its header values, for one turn. A server whose headers cannot be read
   * is left out.
   */
  connections(): Promise<RemoteServerConnection[]>
}

/** The header values in `stored` (a secret), keeping only `names`; none when it is malformed. */
function headersFrom(stored: string | undefined, names: readonly string[]): Record<string, string> {
  if (stored === undefined) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null) return {}
  const values = parsed as Record<string, unknown>
  return Object.fromEntries(
    names.flatMap((name) => (typeof values[name] === 'string' ? [[name, values[name]]] : []))
  )
}

export function createRemoteServerStore({
  storage,
  secrets
}: Pick<DesktopMainContext, 'storage' | 'secrets'>): RemoteServerStore {
  const list = async (): Promise<RemoteServer[]> => remoteServersFrom(await storage.get(REMOTE_SERVERS_KEY))

  // Each change reads, changes and writes the list: they run one at a time.
  let queue: Promise<unknown> = Promise.resolve()
  const serially = <T>(change: () => Promise<T>): Promise<T> => {
    const next = queue.then(change, change)
    queue = next.catch(() => {})
    return next
  }

  return {
    list,

    save: (request) =>
      serially(async () => {
        const servers = await list()
        const kept = servers.find((saved) => saved.name === request.name)
        // Saved headers stay only on the origin they were typed for: never sent to another host.
        const sameOrigin = kept !== undefined && new URL(kept.url).origin === new URL(request.url).origin
        const dropsKept = kept !== undefined && kept.headerNames.length > 0 && !sameOrigin
        const headers = request.headers ?? (dropsKept ? {} : undefined)
        const headerNames = headers ? Object.keys(headers) : (kept?.headerNames ?? [])
        const server: RemoteServer = {
          name: request.name,
          url: request.url,
          readOnlyTools: [...new Set(request.readOnlyTools)],
          headerNames
        }
        // Throws, changing nothing, when the list is full.
        const next = savedRemoteServers(servers, server)
        if (headers) {
          if (headerNames.length === 0) await secrets.delete(remoteHeadersSecret(request.name))
          else await secrets.set(remoteHeadersSecret(request.name), JSON.stringify(headers))
        }
        await storage.set(REMOTE_SERVERS_KEY, next)
        return next
      }),

    remove: (name) =>
      serially(async () => {
        const next = (await list()).filter((saved) => saved.name !== name)
        await storage.set(REMOTE_SERVERS_KEY, next)
        await secrets.delete(remoteHeadersSecret(name))
        return next
      }),

    async connections() {
      const servers = await list()
      const read = await Promise.allSettled(
        servers.map(async (server) => ({
          server,
          headers:
            server.headerNames.length === 0
              ? {}
              : headersFrom(await secrets.get(remoteHeadersSecret(server.name)), server.headerNames)
        }))
      )
      // A server whose headers cannot be read, or are not all there, is left out of the turn:
      // called without them, it would answer as someone else, or not at all.
      return read.flatMap((result) =>
        result.status === 'fulfilled' &&
        result.value.server.headerNames.every((name) => Object.hasOwn(result.value.headers, name))
          ? [result.value]
          : []
      )
    }
  }
}
