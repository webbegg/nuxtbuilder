// Pure module (no `#imports`): runs under plain node vitest.
import type { SettingsSectionId } from './settings-sections'

/** A deep link the host opens (`window.desktop.onOpenLink`). */
export type OpenLink = Parameters<Parameters<DesktopApi['onOpenLink']>[0]>[0]

/** The part of a vue-router resolved route `shellPagePath` reads. */
export interface ResolvedPage {
  matched: readonly { path: string }[]
  params: Record<string, unknown>
  meta: { shell?: unknown }
}

/**
 * The path a deep link to `path` shows, or `undefined` when it shows nothing: the page must be a
 * static page of the shell. A path that fills a route's params (`/chat/:id`, a catch-all) would let
 * any web page choose the record the page opens, and an alert page (`shell: false`) has a window of
 * its own. The path is the page's own, as the app declares it (routes match any case).
 */
export function shellPagePath(resolve: (path: string) => ResolvedPage, path: string): string | undefined {
  const route = resolve(path)
  const page = route.matched.at(-1)
  if (!page || Object.keys(route.params).length > 0 || route.meta.shell === false) return undefined
  return page.path
}

export interface OpenLinkHandlers {
  /** The path to show for a link to `path` (see `shellPagePath`), or `undefined` for none. */
  page: (path: string) => string | undefined
  /** Shows the page at `path` in the main window. */
  navigate: (path: string) => void
  /** Opens Settings at `section`, or at its first section. */
  openSettings: (section?: SettingsSectionId) => void
  /** Every section of the Settings modal (`settingsSections`): a link opens only one of them. */
  settingsSections: readonly { id: SettingsSectionId }[]
}

/**
 * Carries out the app's deep links (`desktop.protocol`): a page link shows that page when it is a
 * static page of the shell (`shellPagePath`); a Settings link opens Settings at the section it
 * names, or at the first one when the app has no such section. A link only shows what the user
 * could open by hand. Outside Electron there are no links.
 */
export function handleOpenLinks(
  desktop: Pick<DesktopApi, 'onOpenLink'> | undefined,
  { page, navigate, openSettings, settingsSections }: OpenLinkHandlers
): void {
  desktop?.onOpenLink((link) => {
    if (link.kind === 'settings') {
      const known = settingsSections.some(section => section.id === link.section)
      openSettings(known ? link.section : undefined)
      return
    }
    const path = page(link.path)
    if (path !== undefined) navigate(path)
  })
}
