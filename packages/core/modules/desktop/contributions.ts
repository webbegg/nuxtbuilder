import type { DesktopMainContribution } from '@nuxtbuilder/kit'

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

/**
 * Validates the contributions collected from every plugin. The kit validates a
 * plugin in isolation; this checks what only the collector can see: ids and
 * channels must be unique across plugins.
 */
export function assertValidContributions(list: readonly DesktopMainContribution[]): void {
  const entryById = new Map<string, string>()
  const ownerByChannel = new Map<string, string>()

  list.forEach((item, index) => {
    assertWellFormed(item, index)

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
      ownerByChannel.set(channel, item.id)
    }
  })
}
