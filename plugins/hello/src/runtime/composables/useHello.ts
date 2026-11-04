// Auto-imported (see `addImportsDir` in module.ts). Shows both ways a plugin reaches
// its back end, an HTTP route served by Nitro and an IPC call into the main process, and
// how its page receives what the main process pushes.
export function useHello() {
  const fetchGreeting = () => $fetch<{ message: string }>('/api/_hello/greeting')

  /**
   * Resolves to `undefined` when there is no Electron bridge (a plain browser tab while
   * developing); callers should degrade gracefully instead of failing.
   */
  async function greetOverIpc(name: string): Promise<string | undefined> {
    const desktop = useDesktop()
    if (!desktop) return undefined
    // `invoke` only accepts channels declared by the installed plugins (typed as DesktopChannel).
    return String(await desktop.invoke('plugin:hello:greet', name))
  }

  /**
   * Calls `listener` with the number of greetings so far each time the main process pushes
   * it (after every `greetOverIpc`). Returns the unsubscribe function; call it when the page
   * unmounts. Returns `undefined` when there is no Electron bridge.
   */
  function onGreeted(listener: (count: number) => void): (() => void) | undefined {
    const desktop = useDesktop()
    if (!desktop) return undefined
    // `onPush` only accepts this plugin's declared channels, and only on its own pages.
    return desktop.onPush('plugin:hello:greeted', (data) => {
      // Pushed data crosses a process boundary: check its shape, never trust its type.
      const count = (data as { count?: unknown } | null)?.count
      if (typeof count === 'number') listener(count)
    })
  }

  return { fetchGreeting, greetOverIpc, onGreeted }
}
