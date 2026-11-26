// The commands of the page in the main window (core's `useCommands`), which the assistant panel's
// plugin may run (kit ADR 0010). The page publishes the list; the host asks the page to run one and
// waits for its answer. Free of `electron`: index.ts wires the IPC and the window.
import type { DesktopTimers } from '@nuxtbuilder/kit/main'

/** The page sends its commands on this channel (`window.desktop.setCommands`). */
export const SET_COMMANDS_CHANNEL = 'desktop:set-commands'
/** The host asks the page to run a command on this channel. */
export const RUN_COMMAND_CHANNEL = 'desktop:run-command'
/** The page answers a run on this channel. */
export const COMMAND_DONE_CHANNEL = 'desktop:command-done'

export const MAX_COMMANDS = 100
/** The longest command id or label, in characters. */
export const MAX_COMMAND_TEXT = 100
/** How long a run waits for the page's answer, in milliseconds. */
export const COMMAND_TIMEOUT_MS = 10_000

/** A command as the page publishes it. */
export interface PageCommand {
  id: string
  label: string
}

/** What the host sends the page to run a command. */
export interface PageCommandRequest {
  requestId: string
  id: string
}

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= MAX_COMMAND_TEXT

/** `value` as a list of commands, with only their ids and labels; `undefined` for anything else. */
export function pageCommandsOf(value: unknown): PageCommand[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_COMMANDS) return undefined
  const commands: PageCommand[] = []
  const ids = new Set<string>()
  for (const item of value) {
    const { id, label } = (typeof item === 'object' && item !== null ? item : {}) as Record<
      string,
      unknown
    >
    if (!isText(id) || !isText(label) || ids.has(id)) return undefined
    ids.add(id)
    commands.push({ id, label })
  }
  return commands
}

export interface PageCommandsOptions {
  /** Whether `sender` (an IPC event's) is the main window's page. */
  isMainWindow: (sender: unknown) => boolean
  /** Sends `request` to the main window's page; `false` when no page is ready (none, or loading). */
  send: (request: PageCommandRequest) => boolean
  timers?: DesktopTimers
  timeoutMs?: number
  newRequestId?: () => string
}

interface Pending {
  resolve: () => void
  /** Rejects with `message`, as is. */
  reject: (message: string) => void
  /** The command's id. */
  id: string
}

/** The main window's commands, and the runs waiting for its answer. */
export interface PageCommands {
  /** The commands the main window's page offers now. */
  list(): readonly PageCommand[]
  /** Takes `value` as the list, when the main window's page sent it and it is well-formed. */
  publish(sender: unknown, value: unknown): void
  /** Settles the run `reply` answers, when the main window's page sent it. */
  done(sender: unknown, reply: unknown): void
  /**
   * Asks the main window's page to run the command `id`; resolves once it ran. Rejects when the
   * page does not offer it, has no window, answers with an error or not within the timeout, and
   * when `signal` aborts.
   */
  run(id: string, options?: { signal?: AbortSignal }): Promise<void>
  /** Forgets the list and fails the waiting runs: the main window's page reloaded or closed. */
  clear(): void
}

export function createPageCommands({
  isMainWindow,
  send,
  timers = globalThis,
  timeoutMs = COMMAND_TIMEOUT_MS,
  newRequestId = () => crypto.randomUUID()
}: PageCommandsOptions): PageCommands {
  let commands: readonly PageCommand[] = Object.freeze([])
  const pending = new Map<string, Pending>()

  return {
    list: () => commands,

    publish(sender: unknown, value: unknown): void {
      if (!isMainWindow(sender)) return
      // A malformed list leaves none, rather than a stale one the model would run in vain.
      const checked = pageCommandsOf(value) ?? []
      commands = Object.freeze(checked.map((command) => Object.freeze(command)))
    },

    done(sender: unknown, reply: unknown): void {
      if (!isMainWindow(sender)) return
      const { requestId, error } = (
        typeof reply === 'object' && reply !== null ? reply : {}
      ) as Record<string, unknown>
      if (typeof requestId !== 'string' || (error !== undefined && typeof error !== 'string'))
        return
      const waiting = pending.get(requestId)
      if (!waiting) return
      if (error === undefined) waiting.resolve()
      else waiting.reject(`The command "${waiting.id}" failed: ${error}`)
    },

    run(id, { signal } = {}) {
      if (signal?.aborted)
        return Promise.reject(new Error(`The command "${id}" was stopped before it ran.`))
      if (!commands.some((command) => command.id === id)) {
        return Promise.reject(new Error(`The page has no command ${JSON.stringify(id)}.`))
      }
      const requestId = newRequestId()
      return new Promise<void>((resolve, reject) => {
        const settle = (outcome: () => void): void => {
          if (!pending.delete(requestId)) return
          timers.clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          outcome()
        }
        const onAbort = (): void =>
          settle(() => reject(new Error(`The command "${id}" was stopped.`)))
        const timer = timers.setTimeout(
          () =>
            settle(() =>
              reject(
                new Error(
                  `The page did not answer the command "${id}" within ${timeoutMs / 1000} s; it may still be running, such as waiting for the user.`
                )
              )
            ),
          timeoutMs
        )
        pending.set(requestId, {
          id,
          resolve: () => settle(resolve),
          reject: (message) => settle(() => reject(new Error(message)))
        })
        signal?.addEventListener('abort', onAbort, { once: true })
        let sent: boolean
        try {
          sent = send({ requestId, id })
        } catch (error) {
          settle(() => reject(error instanceof Error ? error : new Error(String(error))))
          return
        }
        if (!sent) settle(() => reject(new Error('No page is ready to run the command in.')))
      })
    },

    clear() {
      commands = Object.freeze([])
      for (const waiting of [...pending.values()])
        waiting.reject('The page went away before it answered.')
    }
  }
}
