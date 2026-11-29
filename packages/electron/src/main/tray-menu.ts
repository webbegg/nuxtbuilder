// The host's single tray, described without Electron so startup can be tested with fakes.
// `index.ts` turns these descriptions into a real `Tray` and `Menu`.

/** One entry of the tray menu: a clickable item or a separator. */
export type TrayMenuItem =
  { type: 'normal'; label: string; enabled?: boolean; click: () => void } | { type: 'separator' }

/** A named run of items shown together, for example one plugin's items. */
export interface TrayMenuGroup {
  /** Who owns the group (a plugin id); groups never share items. */
  id: string
  items: Extract<TrayMenuItem, { type: 'normal' }>[]
}

/** What the host asks for when it registers the tray. */
export interface TrayOptions {
  /** The app's tray icon, relative to the app root; `undefined` uses the framework icon. */
  icon?: string
  /** Hover text; `undefined` lets the platform glue fall back to the app name. */
  tooltip?: string
  /** Render the icon as a macOS template image, so it follows the menu bar's light or dark look. */
  template: boolean
  /**
   * Runs on a left click instead of opening the menu; a right click then opens the menu.
   * `undefined` keeps the menu on every click.
   */
  onClick?: () => void
}

/** The registered tray, as startup drives it. */
export interface TrayHandle {
  setMenu(items: TrayMenuItem[]): void
  /** Text beside the icon (macOS menu bar only); `''` shows none. */
  setTitle(title: string): void
  /** The icon's bounds on screen, for the popover to open under it. */
  bounds(): TrayBounds
}

/** A rectangle on screen, in pixels. */
export interface TrayBounds {
  x: number
  y: number
  width: number
  height: number
}

/** The host's own actions, always at the top of the menu. */
export interface TrayHostActions {
  open: () => void
  quit: () => void
}

/**
 * The tray menu: the host items (Open, Quit) first, then each non-empty group after a
 * separator, in the given order.
 */
export function buildTrayMenu(
  host: TrayHostActions,
  groups: readonly TrayMenuGroup[] = []
): TrayMenuItem[] {
  const menu: TrayMenuItem[] = [
    { type: 'normal', label: 'Open', click: host.open },
    { type: 'normal', label: 'Quit', click: host.quit }
  ]
  for (const group of groups) {
    if (group.items.length === 0) continue
    menu.push({ type: 'separator' }, ...group.items)
  }
  return menu
}
