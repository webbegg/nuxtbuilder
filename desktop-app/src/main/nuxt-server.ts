import { get } from 'node:http'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Nitro must only ever be reachable from this machine. */
export const NUXT_HOST = '127.0.0.1'
const DEFAULT_DEV_URL = 'http://localhost:3000'

export type Importer = (specifier: string) => Promise<unknown>

// The specifier is computed at runtime, so the bundler must leave `import()` untouched.
const defaultImporter: Importer = (specifier) => import(/* @vite-ignore */ specifier)

export function findFreePort(host: string = NUXT_HOST): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, host, () => {
      const { port } = server.address() as { port: number }
      server.close((err) => (err ? reject(err) : resolve(port)))
    })
  })
}

export interface ResolveEntryOptions {
  isPackaged: boolean
  resourcesPath: string
  /** Electron `app.getAppPath()`; used for the unpackaged fallback. */
  appPath: string
  env: NodeJS.ProcessEnv
}

/** Path to the Nitro node-server entry (`.output/server/index.mjs`). */
export function resolveNuxtEntry({
  isPackaged,
  resourcesPath,
  appPath,
  env
}: ResolveEntryOptions): string {
  if (env.NUXT_OUTPUT_DIR) return join(env.NUXT_OUTPUT_DIR, 'server', 'index.mjs')
  if (isPackaged) return join(resourcesPath, 'nuxt', 'server', 'index.mjs')
  return join(dirname(appPath), 'nuxt-app', '.output', 'server', 'index.mjs')
}

function probe(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const req = get(url, (res) => {
      res.resume()
      resolve(true)
    })
    req.setTimeout(1000, () => req.destroy())
    req.on('error', () => resolve(false))
  })
}

/** Polls `url` until any HTTP response arrives or `timeoutMs` elapses. */
export async function waitForServer(
  url: string,
  timeoutMs: number,
  intervalMs = 100
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await probe(url)) return
    await new Promise((r) => setTimeout(r, intervalMs))
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${url}`)
}

export interface StartOptions {
  entry: string
  env?: NodeJS.ProcessEnv
  importer?: Importer
  timeoutMs?: number
}

/**
 * Starts the Nitro server in-process. Nitro reads NITRO_HOST/NITRO_PORT when
 * its entry module is evaluated and listens immediately, so the environment
 * must be set before the dynamic import.
 */
export async function startNuxtServer({
  entry,
  env = process.env,
  importer = defaultImporter,
  timeoutMs = 15000
}: StartOptions): Promise<string> {
  const port = await findFreePort()
  env.NITRO_HOST = NUXT_HOST
  env.NITRO_PORT = String(port)
  await importer(pathToFileURL(entry).href)
  const url = `http://${NUXT_HOST}:${port}`
  await waitForServer(url, timeoutMs)
  return url
}

export interface ResolveUrlOptions extends ResolveEntryOptions {
  isDev: boolean
  importer?: Importer
}

/** Dev: external `nuxt dev` URL. Otherwise: start the embedded Nitro server. */
export async function resolveNuxtUrl(options: ResolveUrlOptions): Promise<string> {
  const { isDev, env, importer } = options
  if (isDev) return env.NUXT_DEV_URL ?? DEFAULT_DEV_URL
  return startNuxtServer({ entry: resolveNuxtEntry(options), env, importer })
}

export interface StartupErrorMessage {
  title: string
  content: string
}

/** Builds the text shown in the error dialog when the Nuxt server cannot start. */
export function describeStartupError(error: unknown): StartupErrorMessage {
  const detail = error instanceof Error ? error.message : String(error)
  return {
    title: 'Unable to start the application',
    content: `The embedded Nuxt server failed to start.\n\n${detail}`
  }
}
