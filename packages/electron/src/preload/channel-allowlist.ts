export type Invoke = (channel: string, ...args: unknown[]) => Promise<unknown>

/**
 * Wraps `invoke` so only channels in `allowed` reach the main process. The page can
 * pass anything, so the channel is matched exactly and never trusted by type; a
 * rejected channel yields a rejected promise (like any failing IPC call), not a
 * synchronous throw. The list is copied, so it cannot be widened afterwards.
 */
export function createGuardedInvoke(allowed: readonly string[], invoke: Invoke): Invoke {
  const channels = new Set<unknown>(allowed)
  return (channel, ...args) =>
    channels.has(channel)
      ? invoke(channel, ...args)
      : Promise.reject(new Error(`Channel not allowed: ${String(channel)}`))
}
