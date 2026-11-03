import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Nitro must only ever be reachable from this machine. */
export const NUXT_HOST = '127.0.0.1'
const DEFAULT_DEV_URL = 'http://localhost:3000'

export type Importer = (specifier: string) => Promise<unknown>

// The specifier is computed at runtime, so the bundler must leave `import()` untouched.
const defaultImporter: Importer = (specifier) => import(/* @vite-ignore */ specifier)

export interface ResolveEntryOptions {
  isPackaged: boolean
  resourcesPath: string
  /** Electron `app.getAppPath()`: the app package, used for the unpackaged fallback. */
  appPath: string
  env: NodeJS.ProcessEnv
}

/** Path to the Nitro `electron` preset entry (`.output/server/index.mjs`). */
export function resolveNuxtEntry({
  isPackaged,
  resourcesPath,
  appPath,
  env
}: ResolveEntryOptions): string {
  if (env.NUXT_OUTPUT_DIR) return join(env.NUXT_OUTPUT_DIR, 'server', 'index.mjs')
  if (isPackaged) return join(resourcesPath, 'nuxt', 'server', 'index.mjs')
  return join(appPath, '.output', 'server', 'index.mjs')
}

/** Handle to the embedded Nuxt server, owned by the main process. */
export interface NuxtServer {
  url: string
  /** Stops accepting connections and runs Nitro `close` hooks. Idempotent. */
  close(): Promise<void>
}

type StartFn = (options: { host: string; port: number }) => Promise<NuxtServer>

export interface StartOptions {
  entry: string
  importer?: Importer
  timeoutMs?: number
}

/** Raised only by `withTimeout`, so callers can tell a timeout from any other failure. */
class TimeoutError extends Error {
  override name = 'TimeoutError'
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * Starts the Nitro server in-process through the `start()` exported by the
 * `electron` preset entry (packages/core/presets/electron). Port 0 lets the OS pick
 * a free port, so there is no find-then-bind race.
 */
export async function startNuxtServer({
  entry,
  importer = defaultImporter,
  timeoutMs = 15000
}: StartOptions): Promise<NuxtServer> {
  const mod = (await importer(pathToFileURL(entry).href)) as { start?: StartFn } | undefined
  if (typeof mod?.start !== 'function') {
    throw new Error(
      `${entry} does not export a start() function. Build the Nuxt app with the electron preset: ` +
        'run `pnpm build:nuxt` in the app package (the one that owns electron.vite.config.ts)'
    )
  }
  const starting = mod.start({ host: NUXT_HOST, port: 0 })
  try {
    return await withTimeout(
      starting,
      timeoutMs,
      `Timed out after ${timeoutMs}ms waiting for the Nuxt server to listen`
    )
  } catch (error) {
    // If start() still succeeds after we gave up, nobody owns that server: close it.
    starting.then((server) => server.close()).catch(() => {})
    throw error
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface WaitForDevServerOptions {
  fetch?: Fetch
  timeoutMs?: number
  intervalMs?: number
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Polls the external `nuxt dev` server until it answers (any HTTP status), so a
 * dev server that is still booting is waited for and a missing one is reported.
 */
export async function waitForDevServer(
  url: string,
  { fetch = globalThis.fetch, timeoutMs = 30000, intervalMs = 500 }: WaitForDevServerOptions = {}
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    try {
      await fetch(url, { signal: AbortSignal.timeout(remaining) })
      return
    } catch {
      // Not up yet (or the attempt hit the deadline): retry until time runs out.
    }
    await sleep(Math.min(intervalMs, Math.max(0, deadline - Date.now())))
  }
  throw new Error(
    `The Nuxt dev server is not reachable at ${url} after ${timeoutMs / 1000}s. ` +
      'Start it with `pnpm dev:nuxt` in the app package (`pnpm dev` starts Nuxt and Electron together), ' +
      'or point NUXT_DEV_URL at the running server.'
  )
}

export interface ResolveUrlOptions extends ResolveEntryOptions {
  isDev: boolean
  importer?: Importer
  fetch?: Fetch
  devTimeoutMs?: number
  devIntervalMs?: number
}

/** Dev: wait for the external `nuxt dev` server (nothing to close). Otherwise: start the embedded Nitro server. */
export async function resolveNuxtUrl(options: ResolveUrlOptions): Promise<NuxtServer> {
  const { isDev, env, importer } = options
  if (isDev) {
    const url = env.NUXT_DEV_URL ?? DEFAULT_DEV_URL
    await waitForDevServer(url, {
      fetch: options.fetch,
      timeoutMs: options.devTimeoutMs,
      intervalMs: options.devIntervalMs
    })
    return { url, close: async () => {} }
  }
  return startNuxtServer({ entry: resolveNuxtEntry(options), importer })
}

interface ErrorLog {
  error(...args: unknown[]): void
}

/** One thing to close on the way out, named for the log (such as "the Nuxt server"). */
export interface ShutdownPart {
  name: string
  close: () => Promise<void>
}

/**
 * Closes every part side by side, but never waits longer than `ms` and never throws. A part
 * that fails is logged by name; on a timeout, the log names the parts still closing.
 */
export async function closeWithTimeout(
  parts: readonly ShutdownPart[],
  ms: number,
  log: ErrorLog = console
): Promise<'closed' | 'timeout' | 'error'> {
  const closing = new Set<string>()
  let failed = false
  const all = Promise.all(
    parts.map(async ({ name, close }) => {
      closing.add(name)
      try {
        await close()
      } catch (error) {
        failed = true
        log.error(`[shutdown] ${name} failed to close`, error)
      } finally {
        closing.delete(name)
      }
    })
  )
  let timer: NodeJS.Timeout | undefined
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), ms)
  })
  const outcome = await Promise.race([all.then(() => 'done' as const), timedOut])
  clearTimeout(timer)
  if (outcome === 'timeout') {
    const names = [...closing].join(' and ')
    log.error(
      '[shutdown] did not close cleanly',
      new TimeoutError(`Timed out after ${ms}ms waiting for ${names} to close`)
    )
    return 'timeout'
  }
  return failed ? 'error' : 'closed'
}

export interface QuitHandlerOptions {
  /** What to close before quitting. */
  close: readonly ShutdownPart[]
  quit: () => void
  timeoutMs: number
  log?: ErrorLog
}

/**
 * Builds the `before-quit` listener: the first quit is deferred until the
 * server is closed (bounded by `timeoutMs`), then `quit()` re-triggers the
 * quit, which this time passes through.
 */
export function createQuitHandler({
  close,
  quit,
  timeoutMs,
  log = console
}: QuitHandlerOptions): (event: { preventDefault(): void }) => void {
  let state: 'idle' | 'closing' | 'closed' = 'idle'
  return (event) => {
    if (state === 'closed') return
    event.preventDefault()
    if (state === 'closing') return
    state = 'closing'
    void closeWithTimeout(close, timeoutMs, log).then(() => {
      state = 'closed'
      quit()
    })
  }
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
    content: `The Nuxt server failed to start.\n\n${detail}`
  }
}
