// Pure module (no `#imports`): runs under plain node vitest.
import { SETTINGS_SECTIONS, type SettingsSectionId } from './settings-sections'

/** A deep link the host opens (`window.desktop.onOpenLink`). */
export type OpenLink = Parameters<Parameters<DesktopApi['onOpenLink']>[0]>[0]

export interface OpenLinkHandlers {
  /** The page at `path`, or `undefined` when the app has none there. */
  route: (path: string) => { shell: boolean } | undefined
  /** Shows the page at `path` in the main window. */
  navigate: (path: string) => void
  /** Opens Settings at `section`, or at its first section. */
  openSettings: (section?: SettingsSectionId) => void
}

const isSection = (id: string | undefined): id is SettingsSectionId =>
  SETTINGS_SECTIONS.some(section => section.id === id)

/**
 * Carries out the app's deep links (`desktop.protocol`): a page link shows that page, when the
 * app has it in its shell (an alert page has its own window); a Settings link opens Settings at
 * the section it names, or at the first one when the app has no such section. A link only shows
 * what the user could open by hand. Outside Electron there are no links.
 */
export function handleOpenLinks(
  desktop: Pick<DesktopApi, 'onOpenLink'> | undefined,
  { route, navigate, openSettings }: OpenLinkHandlers
): void {
  desktop?.onOpenLink((link) => {
    if (link.kind === 'settings') {
      openSettings(isSection(link.section) ? link.section : undefined)
    } else if (route(link.path)?.shell) {
      navigate(link.path)
    }
  })
}
