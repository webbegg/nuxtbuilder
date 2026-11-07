// What the user did with inbox items, kept on this machine only: GitHub and Jira are never
// written to. An item is snoozed until a time or discarded; either way it comes back when it has
// newer activity than when it was triaged. Pure, so the main module and the Home card both
// import it.

import { isItemKey, isoDate, type InboxItem } from './inbox'

export const ASSISTANT_CHANNELS = {
  /** Answers the `Triage` as stored. */
  triage: 'plugin:assistant:triage',
  /** Snoozes an item (`{ key, updatedAt, preset }`); answers the `Triage`. */
  snooze: 'plugin:assistant:snooze',
  /** Discards an item (`{ key, updatedAt }`); answers the `Triage`. */
  discard: 'plugin:assistant:discard',
  /** Brings an item back, given its key; answers the `Triage`. */
  restore: 'plugin:assistant:restore'
} as const

export type AssistantChannel = (typeof ASSISTANT_CHANNELS)[keyof typeof ASSISTANT_CHANNELS]

export const SNOOZE_PRESETS = ['1h', 'tomorrow'] as const
export type SnoozePreset = (typeof SNOOZE_PRESETS)[number]

export const isSnoozePreset = (value: unknown): value is SnoozePreset => SNOOZE_PRESETS.includes(value as SnoozePreset)

/** What was done with an item, its last activity (ISO) and when (`at`, epoch ms) it was done. */
export type TriageEntry =
  | { state: 'snoozed'; until: number; updatedAt: string; at: number }
  | { state: 'discarded'; updatedAt: string; at: number }

/** Item key → what was done with it. */
export type Triage = Record<string, TriageEntry>

/** The item as triage sees it: the key and the last activity. */
export type TriagedItem = Pick<InboxItem, 'key' | 'updatedAt'>

/** Entries triaged longer ago than this are forgotten. */
export const KEEP_DAYS = 30

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** The hour "until tomorrow" snoozes to. */
const TOMORROW_HOUR = 9

/** When a snooze of `preset` made at `now` ends: an hour on, or 09:00 of the next local day. */
export function snoozeUntil(preset: SnoozePreset, now: number): number {
  if (preset === '1h') return now + HOUR
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  return tomorrow.setHours(TOMORROW_HOUR, 0, 0, 0)
}

const put = (triage: Triage, key: string, entry: TriageEntry): Triage => ({ ...triage, [key]: entry })

export const snooze = (triage: Triage, item: TriagedItem, preset: SnoozePreset, now: number): Triage =>
  put(triage, item.key, { state: 'snoozed', until: snoozeUntil(preset, now), updatedAt: isoDate(item.updatedAt), at: now })

export const discard = (triage: Triage, item: TriagedItem, now: number): Triage =>
  put(triage, item.key, { state: 'discarded', updatedAt: isoDate(item.updatedAt), at: now })

export function restore(triage: Triage, key: string): Triage {
  return Object.fromEntries(Object.entries(triage).filter(([other]) => other !== key))
}

/**
 * The items not set aside: a discarded item stays hidden unless it has newer activity than when
 * it was discarded; a snoozed one is hidden until its time, or until it has newer activity.
 */
export function visible<T extends TriagedItem>(items: readonly T[], triage: Triage, now: number): T[] {
  return items.filter((item) => {
    const entry = Object.hasOwn(triage, item.key) ? triage[item.key] : undefined
    if (!entry) return true
    if (Date.parse(item.updatedAt) > Date.parse(entry.updatedAt)) return true
    return entry.state === 'snoozed' && now >= entry.until
  })
}

/**
 * The entries triaged within the last `KEEP_DAYS` days. By the triage time, not the item's
 * activity: a discarded item that stays quiet must not come back.
 */
export function prune(triage: Triage, now: number): Triage {
  const from = now - KEEP_DAYS * DAY
  return Object.fromEntries(Object.entries(triage).filter(([, entry]) => entry.at >= from))
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isDate = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Triage read back from storage: malformed entries and keys are dropped, extra fields stripped. */
export function parseTriage(value: unknown): Triage {
  if (!isObject(value)) return {}
  const triage: Triage = {}
  for (const [key, entry] of Object.entries(value)) {
    if (!isItemKey(key) || !isObject(entry) || !isDate(entry.updatedAt) || !isTime(entry.at)) continue
    const { updatedAt, at } = entry
    if (entry.state === 'discarded') triage[key] = { state: 'discarded', updatedAt, at }
    else if (entry.state === 'snoozed' && isTime(entry.until)) {
      triage[key] = { state: 'snoozed', until: entry.until, updatedAt, at }
    }
  }
  return triage
}
