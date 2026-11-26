// Pure module (no `#imports`): runs under plain node vitest.
import type { ColorModePreference } from './appearance'
import type { SettingsSectionEntry, SettingsSectionId } from './settings-sections'

/** A sidebar entry, in the shape `UNavigationMenu` takes. */
export interface ShellNavLink {
  label: string
  icon?: string
  to: string
  /** Active on this exact path only (Home would otherwise match every page). */
  exact?: boolean
}

/** A plugin's nav item (`#build/desktop/nav-items`). */
export interface NavItemData {
  label: string
  icon?: string
  to: string
}

/**
 * The sidebar's entries: Home, then the plugins' nav items in plugin order. An item is active
 * on its page and the pages below it, unless another item links below it: then it is active on
 * its own page only, so two entries never light up together.
 */
export function shellNavLinks(items: readonly NavItemData[]): ShellNavLink[] {
  const hasItemBelow = (to: string) => items.some(other => other.to.startsWith(`${to}/`))
  return [
    { label: 'Home', icon: 'i-lucide-house', to: '/', exact: true },
    ...items.map(({ label, icon, to }) => ({
      label,
      ...(icon && { icon }),
      to,
      ...(hasItemBelow(to) && { exact: true })
    }))
  ]
}

/** A command palette entry, in the shape `UCommandPalette` groups take. */
export interface PaletteItem {
  label: string
  icon?: string
  to?: string
  onSelect?: () => void
}

export interface PaletteGroup {
  id: string
  label: string
  items: PaletteItem[]
}

export interface PaletteActions {
  nav: readonly ShellNavLink[]
  /** Every section of the Settings modal (`settingsSections`). */
  settings: readonly SettingsSectionEntry[]
  openSettings: (section: SettingsSectionId) => void
  /** Saves the color mode like Settings › Appearance does. */
  setColorMode: (mode: ColorModePreference) => void
}

const COLOR_MODE_ITEMS: ReadonlyArray<{ mode: ColorModePreference, label: string, icon: string }> = [
  { mode: 'light', label: 'Light mode', icon: 'i-lucide-sun' },
  { mode: 'dark', label: 'Dark mode', icon: 'i-lucide-moon' },
  { mode: 'system', label: 'System mode', icon: 'i-lucide-monitor' }
]

/** The ⌘K palette: go to a page, open a Settings section, switch the color mode. */
export function paletteGroups({ nav, settings, openSettings, setColorMode }: PaletteActions): PaletteGroup[] {
  return [
    {
      id: 'go-to',
      label: 'Go to',
      items: nav.map(({ label, icon, to }) => ({ label, ...(icon && { icon }), to }))
    },
    {
      id: 'settings',
      label: 'Settings',
      items: settings.map(section => ({
        label: section.label,
        icon: section.icon,
        onSelect: () => openSettings(section.id)
      }))
    },
    {
      id: 'appearance',
      label: 'Appearance',
      items: COLOR_MODE_ITEMS.map(({ mode, label, icon }) => ({
        label,
        icon,
        onSelect: () => setColorMode(mode)
      }))
    }
  ]
}

/**
 * Width of the collapsed sidebar rail, in rem. On macOS the window buttons sit over the
 * sidebar's top-left corner (16 px in, about 52 px wide), so the rail must be wider than them.
 */
export function sidebarCollapsedSize(platform: string | undefined): number {
  return platform === 'darwin' ? 5 : 4
}
