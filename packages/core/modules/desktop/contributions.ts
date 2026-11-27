import type { DesktopAssistantPanel, DesktopMainContribution, DesktopNavItem, DesktopSettingsPage } from '@nuxtbuilder/kit'
import { SETTINGS_SECTIONS } from '../../app/utils/settings-sections'

function describeValue(value: unknown): string {
  return JSON.stringify(value) ?? String(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

function assertWellFormed(item: unknown, index: number): asserts item is DesktopMainContribution {
  const candidate = item as Partial<DesktopMainContribution> | null
  const valid
    = typeof candidate === 'object'
      && candidate !== null
      && isNonEmptyString(candidate.id)
      && isNonEmptyString(candidate.entry)
      && Array.isArray(candidate.channels)
      && candidate.channels.every(isNonEmptyString)
  if (!valid) {
    throw new Error(
      `Invalid desktop main contribution at index ${index}: expected { id, entry, channels } with non-empty strings, got ${describeValue(item)}.`
    )
  }
}

const isPlainObject = (value: object): boolean => {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** Why `value` is not a JSON value, or `undefined` when it is one (containers aside). */
function unserializable(value: unknown): string | undefined {
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return undefined
    case 'number':
      return Number.isFinite(value) ? undefined : String(value)
    case 'object':
      if (value === null || Array.isArray(value) || isPlainObject(value)) return undefined
      return `a ${value.constructor?.name ?? 'non-plain object'}`
    case 'undefined':
      return 'undefined'
    default:
      return `a ${typeof value}`
  }
}

/**
 * Plugin options travel to the main process as JSON written into the main bundle, so
 * each value must survive `JSON.stringify` unchanged. `undefined` object properties are
 * accepted: JSON drops them, as when an app passes an unset environment variable.
 */
function assertSerializableOptions(id: string, options: unknown): void {
  if (typeof options !== 'object' || options === null || Array.isArray(options) || !isPlainObject(options)) {
    throw new Error(`Plugin "${id}": options must be a plain object, got ${describeValue(options)}.`)
  }
  const fail = (path: string, what: string): never => {
    throw new Error(
      `Plugin "${id}": option "${path}" cannot be serialized to JSON (${what}). `
      + 'Plugin options reach the main process as JSON: use strings, numbers, booleans, null, arrays and plain objects.'
    )
  }
  const visit = (value: unknown, path: string, ancestors: readonly object[]): void => {
    const reason = unserializable(value)
    if (reason !== undefined) fail(path, reason)
    if (typeof value !== 'object' || value === null) return
    if (ancestors.includes(value)) fail(path, 'a circular reference')
    const inside = [...ancestors, value]
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`, inside))
      return
    }
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) visit(item, `${path}.${key}`, inside)
    }
  }
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined) visit(value, key, [options])
  }
}

/** An app has one assistant panel: a second plugin adding one fails the build, naming both. */
export function assertSingleAssistantPanel(panels: readonly DesktopAssistantPanel[]): void {
  if (panels.length > 1) {
    throw new Error(
      `An app has one assistant panel: plugins ${panels.map(panel => `"${panel.id}"`).join(' and ')} each add one. Keep one of them.`
    )
  }
}

/**
 * A plugin's Settings page is named after the plugin: a plugin named like a built-in section
 * (`appearance`) would hide it, so the collector rejects that, and two pages of one id.
 */
export function assertValidSettingsPages(pages: readonly DesktopSettingsPage[]): void {
  const byId = new Map<string, DesktopSettingsPage>()
  for (const page of pages) {
    if (SETTINGS_SECTIONS.some(section => section.id === page.id)) {
      throw new Error(
        `The plugin "${page.id}" cannot add its Settings page ("${page.label}"): its id is the built-in section "${page.id}". Rename the plugin.`
      )
    }
    const previous = byId.get(page.id)
    if (previous) {
      throw new Error(`Two Settings pages, "${previous.label}" and "${page.label}", have the id "${page.id}".`)
    }
    byId.set(page.id, page)
  }
}

/**
 * Two nav items linking to the same page would show two entries that light up together: only
 * the collector sees every plugin's items, so it rejects that, naming both.
 */
export function assertUniqueNavItems(items: readonly DesktopNavItem[]): void {
  const byPath = new Map<string, DesktopNavItem>()
  for (const item of items) {
    const previous = byPath.get(item.to)
    if (previous) {
      throw new Error(
        `Two nav items link to "${item.to}": "${previous.label}" (plugin "${previous.id}") and "${item.label}" (plugin "${item.id}").`
      )
    }
    byPath.set(item.to, item)
  }
}

/**
 * Validates the contributions collected from every plugin. The kit validates a
 * plugin in isolation; this checks what only the collector can see: ids and
 * channels must be unique across plugins. It also checks that each plugin's options
 * can be written into the main bundle as JSON, naming the plugin and the option.
 */
export function assertValidContributions(list: readonly DesktopMainContribution[]): void {
  const entryById = new Map<string, string>()
  const ownerByChannel = new Map<string, string>()

  list.forEach((item, index) => {
    assertWellFormed(item, index)
    if (item.options !== undefined) assertSerializableOptions(item.id, item.options)

    const previousEntry = entryById.get(item.id)
    if (previousEntry !== undefined) {
      throw new Error(
        `Duplicate desktop plugin id "${item.id}": contributed by "${previousEntry}" and "${item.entry}".`
      )
    }
    entryById.set(item.id, item.entry)

    for (const channel of item.channels) {
      const owner = ownerByChannel.get(channel)
      if (owner === item.id) {
        throw new Error(`Plugin "${item.id}" declares channel "${channel}" more than once.`)
      }
      if (owner !== undefined) {
        throw new Error(`Channel "${channel}" is declared by both "${owner}" and "${item.id}".`)
      }
      // The kit checks this for its plugins; a contribution pushed on the raw hook could otherwise
      // take another's channels, such as the app's `plugin:app:*`, which reach the app's pages.
      if (!channel.startsWith(`plugin:${item.id}:`)) {
        throw new Error(`Plugin "${item.id}" declares channel "${channel}": its channels start with "plugin:${item.id}:".`)
      }
      ownerByChannel.set(channel, item.id)
    }
  })
}
