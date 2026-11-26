// The app's deep links (`desktop.protocol`): `<scheme>://<page path>` opens a page of the app,
// `<scheme>://settings[/<section>]` opens Settings. Any web page or app can make the user open
// one, so a link only ever shows a page: it carries no query, fragment or data, and its path is
// plain segments, checked here on the raw text (URL parsing would resolve `..` first).

/** The channel the host sends the main window's page the links it opens on (`onOpenLink`). */
export const DEEP_LINK_CHANNEL = 'desktop:open-link'

/** What a deep link opens; sent to the main window's page as is. */
export type DeepLink = { kind: 'page'; path: string } | { kind: 'settings'; section?: string }

/** Longer than any link the app would make: such a link is refused, not cut. */
const MAX_LENGTH = 2048

// `<scheme>://<rest>`, then an optional query or fragment, which is dropped.
const LINK = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^?#]*)(?:[?#][\s\S]*)?$/
// One path segment: no dots, so no `.` or `..`, no percent-encoding, no separators.
const SEGMENT = /^[A-Za-z0-9_-]+$/

/** The page or Settings section `url` opens, or `undefined` when it is not a valid link of `scheme`. */
export function parseDeepLink(url: string, scheme: string): DeepLink | undefined {
  if (url.length > MAX_LENGTH) return undefined
  const match = LINK.exec(url)
  if (!match || match[1]!.toLowerCase() !== scheme) return undefined
  return linkOfPath(match[2]!)
}

/**
 * What the path part of a link opens, such as `jira/tickets` or `settings/general`, or `undefined`
 * when it is not plain segments. A leading and a trailing `/` are ignored.
 */
function linkOfPath(path: string): DeepLink | undefined {
  const rest = path.replace(/^\//, '').replace(/\/$/, '')
  if (rest === '') return { kind: 'page', path: '/' }
  const segments = rest.split('/')
  if (!segments.every((segment) => SEGMENT.test(segment))) return undefined
  // Settings in any case, as the app's routes match any case; its section ids are lowercase.
  if (segments[0]!.toLowerCase() !== 'settings') {
    return { kind: 'page', path: `/${segments.join('/')}` }
  }
  if (segments.length > 2) return undefined
  const section = segments[1]?.toLowerCase()
  return section === undefined ? { kind: 'settings' } : { kind: 'settings', section }
}

/**
 * `link` as the host sends it to the main window, when the assistant panel's plugin may open it
 * (`DesktopAssistant.open`): a page whose path is plain segments, or Settings at a section, with the
 * same rules and the same case folding as a deep link. `undefined` for anything else.
 */
export function assistantLinkOf(link: unknown): DeepLink | undefined {
  if (typeof link !== 'object' || link === null) return undefined
  const { kind, path, section } = link as Record<string, unknown>
  if (kind === 'page') {
    return typeof path === 'string' && path.length <= MAX_LENGTH ? linkOfPath(path) : undefined
  }
  if (kind !== 'settings') return undefined
  if (section === undefined) return { kind: 'settings' }
  if (typeof section !== 'string' || section.length > MAX_LENGTH) return undefined
  const opened = linkOfPath(`settings/${section}`)
  return opened?.kind === 'settings' ? opened : undefined
}

/**
 * The valid links of `scheme` among a launch's arguments (Windows and Linux pass them there).
 * A launch opens only its last one: see `startMain`.
 */
export function deepLinksIn(argv: readonly string[] | undefined, scheme: string): DeepLink[] {
  return (argv ?? []).flatMap((arg) => {
    const link = parseDeepLink(arg, scheme)
    return link ? [link] : []
  })
}
