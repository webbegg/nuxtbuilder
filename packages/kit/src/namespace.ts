// Pure naming rules for plugin namespaces. No Nuxt imports: everything here is
// derived from the plugin id and is unit tested directly.

import { pluginPagePrefix } from './shared'

const PLUGIN_ID_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
const CHANNEL_NAME_PATTERN = /^[a-z][a-zA-Z0-9-]*$/

export interface PluginNamespace {
  readonly id: string
  /** Prefix every plugin server route must live under: `/api/_<id>/`. */
  readonly apiPrefix: string
  /** Prefix every plugin page lives under: `/<id>/` (the page `/<id>` itself included). */
  readonly pagePrefix: string
  /** Prefix applied to auto-registered components: the PascalCase id. */
  readonly componentPrefix: string
  /** Default `nuxt.config` key for the plugin options: the camelCase id. */
  readonly configKey: string
  /** Builds an IPC channel name: `plugin:<id>:<name>`. */
  channel(name: string): string
}

function describe(value: unknown): string {
  return JSON.stringify(value) ?? String(value)
}

/** Throws unless `id` is lowercase kebab-case (letters, digits and single hyphens). */
/** Whether `id` is a plugin id: lowercase kebab-case, as `assertPluginId` wants. */
export function isPluginId(id: unknown): id is string {
  return typeof id === 'string' && PLUGIN_ID_PATTERN.test(id)
}

export function assertPluginId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || !PLUGIN_ID_PATTERN.test(id)) {
    throw new Error(
      `Invalid desktop plugin id ${describe(id)}: use lowercase kebab-case (${PLUGIN_ID_PATTERN}), e.g. "my-notes".`
    )
  }
}

export function toCamelCase(id: string): string {
  return id.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase())
}

export function toPascalCase(id: string): string {
  const camel = toCamelCase(id)
  return camel.charAt(0).toUpperCase() + camel.slice(1)
}

function channelPrefix(id: string): string {
  return `plugin:${id}:`
}

function assertChannelName(id: string, name: string, subject = name): void {
  if (!CHANNEL_NAME_PATTERN.test(name)) {
    throw new Error(
      `Plugin "${id}": invalid channel name ${describe(subject)} (expected ${CHANNEL_NAME_PATTERN}).`
    )
  }
}

export function createNamespace(id: string): PluginNamespace {
  assertPluginId(id)
  return {
    id,
    apiPrefix: `/api/_${id}/`,
    pagePrefix: pluginPagePrefix(id),
    componentPrefix: toPascalCase(id),
    configKey: toCamelCase(id),
    channel(name) {
      assertChannelName(id, name)
      return `${channelPrefix(id)}${name}`
    }
  }
}

/**
 * Validates the IPC channels a plugin declares for its main-process code: every
 * entry must be `plugin:<id>:<name>` and appear once.
 */
export function assertChannels(id: string, channels: readonly string[]): void {
  if (!Array.isArray(channels)) {
    throw new Error(`Plugin "${id}": main.channels must be an array of strings.`)
  }
  const prefix = channelPrefix(id)
  const seen = new Set<string>()
  for (const channel of channels) {
    if (typeof channel !== 'string') {
      throw new Error(`Plugin "${id}": main.channels must be an array of strings.`)
    }
    if (!channel.startsWith(prefix)) {
      throw new Error(`Plugin "${id}": channel ${describe(channel)} must start with "${prefix}".`)
    }
    assertChannelName(id, channel.slice(prefix.length), channel)
    if (seen.has(channel)) {
      throw new Error(`Plugin "${id}": duplicate channel ${describe(channel)}.`)
    }
    seen.add(channel)
  }
}
