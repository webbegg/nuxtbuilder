// Where the remote MCP servers are kept (kit ADR 0014): the list in the plugin's storage, and each
// server's URL and header values in its encrypted secrets, under the server's name. The list holds
// only the URL's origin and the headers' names, so no channel can answer a secret.
import type { DesktopMainContext } from '@nuxtbuilder/kit/main'
import {
  originOf,
  remoteServersFrom,
  savedRemoteServers,
  type RemoteServer,
  type RemoteServerSave
} from './remote-servers'
import type { RemoteServerConnection } from './remote-tools'

/** The `storage` key of the list of servers. */
export const REMOTE_SERVERS_KEY = 'remote-servers'

/** The `secrets` key of the URL and header values of the server named `name`. */
export const remoteServerSecret = (name: string): string => `remote-server:${name}`

/** What a server's secret holds. */
interface ServerSecret {
  url: string
  headers: Record<string, string>
}

export interface RemoteServerStore {
  list(): Promise<RemoteServer[]>
  /** Saves a checked `RemoteServerSave`; answers the list. Throws for a new server with no URL. */
  save(server: RemoteServerSave): Promise<RemoteServer[]>
  /** Removes the server named `name` and its secret, if any; answers the list. */
  remove(name: string): Promise<RemoteServer[]>
  /**
   * Each saved server with its URL and header values, for one turn. A server whose secret cannot
   * be read, lacks a header, or holds a URL on another origin than the list's is left out.
   */
  connections(): Promise<RemoteServerConnection[]>
}

/** The secret in `stored`; `undefined` when it is missing or malformed. */
function secretFrom(stored: string | undefined): ServerSecret | undefined {
  if (stored === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(stored)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const { url, headers } = parsed as Record<string, unknown>
  if (typeof url !== 'string' || typeof headers !== 'object' || headers === null) return undefined
  const values = Object.fromEntries(
    Object.entries(headers).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  )
  return { url, headers: values }
}

/** Whether `url` parses and has `origin`. */
function hasOrigin(url: string, origin: string): boolean {
  try {
    return originOf(url) === origin
  } catch {
    return false
  }
}

export function createRemoteServerStore({
  storage,
  secrets
}: Pick<DesktopMainContext, 'storage' | 'secrets'>): RemoteServerStore {
  const list = async (): Promise<RemoteServer[]> => remoteServersFrom(await storage.get(REMOTE_SERVERS_KEY))
  const readSecret = async (name: string): Promise<ServerSecret | undefined> =>
    secretFrom(await secrets.get(remoteServerSecret(name)))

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
        const keptSecret = kept ? await readSecret(kept.name) : undefined
        const url = request.url ?? keptSecret?.url
        if (url === undefined) throw new Error('Enter the server URL.')
        const origin = originOf(url)
        // Saved headers stay only on the origin they were typed for: never sent to another host.
        const keptHeaders = kept?.origin === origin ? (keptSecret?.headers ?? {}) : {}
        const headers = request.headers ?? keptHeaders
        const server: RemoteServer = {
          name: request.name,
          origin,
          readOnlyTools: [...new Set(request.readOnlyTools)],
          headerNames: Object.keys(headers)
        }
        // Throws, changing nothing, when the list is full.
        const next = savedRemoteServers(servers, server)
        await secrets.set(remoteServerSecret(request.name), JSON.stringify({ url, headers } satisfies ServerSecret))
        await storage.set(REMOTE_SERVERS_KEY, next)
        return next
      }),

    remove: (name) =>
      serially(async () => {
        const next = (await list()).filter((saved) => saved.name !== name)
        await storage.set(REMOTE_SERVERS_KEY, next)
        await secrets.delete(remoteServerSecret(name))
        return next
      }),

    async connections() {
      const servers = await list()
      const read = await Promise.allSettled(
        servers.map(async (server) => ({ server, secret: await readSecret(server.name) }))
      )
      // A server whose secret cannot be read, or does not match the list, is left out of the
      // turn: called without its headers, it would answer as someone else, or not at all.
      return read.flatMap((result): RemoteServerConnection[] => {
        if (result.status !== 'fulfilled') return []
        const { server, secret } = result.value
        if (!secret || !hasOrigin(secret.url, server.origin)) return []
        if (!server.headerNames.every((name) => Object.hasOwn(secret.headers, name))) return []
        const headers = Object.fromEntries(server.headerNames.map((name) => [name, secret.headers[name]!]))
        return [{ server, url: secret.url, headers }]
      })
    }
  }
}
