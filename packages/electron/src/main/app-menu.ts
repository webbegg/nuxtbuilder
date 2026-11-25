import type { MenuItemConstructorOptions } from 'electron'

/** Menu commands the renderer carries out, sent on `MENU_ACTION_CHANNEL`. */
export const MENU_ACTIONS = ['open-settings'] as const

export type MenuAction = (typeof MENU_ACTIONS)[number]

/**
 * The host sends the main window its menu commands on this channel. Kept in step with the
 * preload's copy (pinned by preload/menu-action.test.ts).
 */
export const MENU_ACTION_CHANNEL = 'desktop:menu-action'

export interface ApplicationMenuInput {
  platform: NodeJS.Platform
  /** The macOS app menu's title. */
  appName: string
  /** Reload and the developer tools are for development only. */
  isDev: boolean
  /** Settings…: shows the main window with the Settings modal open. */
  openSettings: () => void
}

/**
 * The application menu, platform by platform: on macOS the app menu (About, Settings…,
 * Services, Hide, Quit) comes first; elsewhere Settings… and Quit live in File. Edit and
 * Window are Electron's standard role menus, which also give the text fields their copy,
 * paste and undo shortcuts on macOS. There is no zoom: the native window buttons would not
 * follow the page, and the title bar would no longer line up with them.
 */
export function buildApplicationMenu({
  platform,
  appName,
  isDev,
  openSettings
}: ApplicationMenuInput): MenuItemConstructorOptions[] {
  const settings: MenuItemConstructorOptions = {
    label: 'Settings…',
    accelerator: 'CmdOrCtrl+,',
    click: () => openSettings()
  }

  const view: MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      ...(isDev
        ? ([
            { role: 'reload' },
            { role: 'forceReload' },
            { role: 'toggleDevTools' },
            { type: 'separator' }
          ] satisfies MenuItemConstructorOptions[])
        : []),
      { role: 'togglefullscreen' }
    ]
  }

  if (platform === 'darwin') {
    return [
      {
        label: appName,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          settings,
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      { role: 'fileMenu' },
      { role: 'editMenu' },
      view,
      { role: 'windowMenu' }
    ]
  }

  return [
    { label: 'File', submenu: [settings, { type: 'separator' }, { role: 'quit' }] },
    { role: 'editMenu' },
    view,
    { role: 'windowMenu' }
  ]
}
