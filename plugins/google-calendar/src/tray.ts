import type { DesktopTray, DesktopTrayItem } from '@nuxtbuilder/kit/main'

/**
 * Splits the plugin's single tray group into parts that each set their own items, such as
 * the Google session's "Sign in to Google…" and the next meeting. The group shows every
 * part's items, in the order the parts were created, and is cleared when all are empty.
 */
export function createTrayParts(tray: DesktopTray): { part(): DesktopTray } {
  const parts: DesktopTrayItem[][] = []
  const show = (): void => {
    const items = parts.flat()
    if (items.length === 0) tray.clear()
    else tray.set(items)
  }
  return {
    part() {
      const index = parts.push([]) - 1
      return {
        set(items) {
          parts[index] = [...items]
          show()
        },
        clear() {
          parts[index] = []
          show()
        }
      }
    }
  }
}
