// Auto-imported (see `addImportsDir` in module.ts). Shows both ways a plugin reaches
// its back end: an HTTP route served by Nitro and an IPC call into the main process.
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

  return { fetchGreeting, greetOverIpc }
}
