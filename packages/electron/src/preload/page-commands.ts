// The page's commands for the assistant (kit ADR 0010): the page publishes them, and the host asks
// it to run one. Kept in step with the channels in main/page-commands.ts (pinned by
// page-commands.test.ts); not imported from there so the sandboxed preload bundle stays small.
export const PRELOAD_COMMAND_CHANNELS = {
  set: 'desktop:set-commands',
  run: 'desktop:run-command',
  done: 'desktop:command-done'
} as const

type Listener = (event: unknown, ...args: unknown[]) => void

/** The slice of Electron's `ipcRenderer` the bridge needs. */
export interface CommandIpcLike {
  on(channel: string, listener: Listener): void
  invoke(channel: string, ...args: unknown[]): Promise<unknown>
}

/** What the page runs a command with: the command's id. */
export type RunCommandListener = (id: string) => void | Promise<void>

export interface PageCommandBridge {
  setCommands(commands: { id: string; label: string }[]): Promise<void>
  onRunCommand(listener: RunCommandListener): () => void
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Builds `window.desktop.setCommands` and `onRunCommand`. The host's run requests go to the last
 * listener; its answer, or the error it throws, goes back with the request id, which the page never
 * sees. With no listener, the host is told the page runs no commands.
 */
export function createPageCommandBridge(ipcRenderer: CommandIpcLike): PageCommandBridge {
  let current: RunCommandListener | undefined
  ipcRenderer.on(PRELOAD_COMMAND_CHANNELS.run, (_event, request) => {
    const { requestId, id } = (
      typeof request === 'object' && request !== null ? request : {}
    ) as Record<string, unknown>
    if (typeof requestId !== 'string' || typeof id !== 'string') return
    const listener = current
    void (async () => {
      let error: string | undefined = 'The page runs no commands.'
      if (listener) {
        try {
          await listener(id)
          error = undefined
        } catch (thrown) {
          error = messageOf(thrown)
        }
      }
      await ipcRenderer.invoke(
        PRELOAD_COMMAND_CHANNELS.done,
        error === undefined ? { requestId } : { requestId, error }
      )
    })().catch((thrown: unknown) => {
      // The host refused the answer (a closing window, say); it fails the run by its own timeout.
      console.warn('[commands] the host did not take the answer:', messageOf(thrown))
    })
  })
  return {
    setCommands: async (commands) => {
      await ipcRenderer.invoke(PRELOAD_COMMAND_CHANNELS.set, commands)
    },
    onRunCommand: (listener) => {
      const own: RunCommandListener = (id) => listener(id)
      current = own
      return () => {
        if (current === own) current = undefined
      }
    }
  }
}
