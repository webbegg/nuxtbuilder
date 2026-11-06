// Pure module (no `#imports`): the desktop bridge is injected so it runs under node vitest.

/** The part of `window.desktop` behind the "Desktop notifications" switch. */
export interface DesktopNotificationsApi {
  getNotificationsEnabled(): Promise<boolean>
  setNotificationsEnabled(enabled: boolean): Promise<boolean>
}

/**
 * Whether the "Desktop notifications" switch is on. Never throws: no bridge, an older host,
 * a failed read or an unexpected value give `undefined`, and Settings hides the switch.
 */
export async function loadNotificationsEnabled(
  desktop: Partial<Pick<DesktopNotificationsApi, 'getNotificationsEnabled'>> | undefined
): Promise<boolean | undefined> {
  if (typeof desktop?.getNotificationsEnabled !== 'function') return undefined
  try {
    const enabled: unknown = await desktop.getNotificationsEnabled()
    return typeof enabled === 'boolean' ? enabled : undefined
  } catch {
    return undefined
  }
}

/** Turns every notification of the app on or off; resolves with what the host saved. */
export async function changeNotificationsEnabled(
  desktop: Partial<Pick<DesktopNotificationsApi, 'setNotificationsEnabled'>> | undefined,
  enabled: boolean
): Promise<boolean> {
  if (typeof desktop?.setNotificationsEnabled !== 'function') {
    throw new Error('Notifications are not available')
  }
  return (await desktop.setNotificationsEnabled(enabled)) === true
}

/**
 * Toast payload shown when switching fails (the switch is read again). It never includes
 * the raw error: IPC errors carry Electron's prefix and file paths.
 */
export function notificationsErrorToast() {
  return {
    title: 'Could not change notifications',
    description: 'The setting was left as it was.',
    color: 'error' as const
  }
}
