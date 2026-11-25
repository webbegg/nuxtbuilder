// Pure module (no `#imports`): runs under plain node vitest.

export interface MenuActionHandlers {
  openSettings: () => void
}

/**
 * Carries out the application menu's commands (`window.desktop.onMenuAction`): Settings…
 * opens the Settings modal. Outside Electron there is no menu and nothing to listen to.
 */
export function handleMenuActions(
  desktop: Pick<DesktopApi, 'onMenuAction'> | undefined,
  { openSettings }: MenuActionHandlers
): void {
  desktop?.onMenuAction((action) => {
    if (action === 'open-settings') openSettings()
  })
}
