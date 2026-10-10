/**
 * Electron bridge exposed by the desktop shell, or `undefined` during SSR
 * and when running in a regular browser.
 */
export function useDesktop(): DesktopApi | undefined {
  if (!import.meta.client) return undefined
  return window.desktop
}
