import { describe, expect, it } from 'vitest'
import type { InboxItem } from './inbox'
import { discard, parseTriage, prune, restore, snooze, snoozeUntil, visible, type Triage } from './triage'

const DAY = 86_400_000
// Saturday 7 November 2026, 10:15 local time.
const NOW = new Date(2026, 10, 7, 10, 15).getTime()

const item = (key: string, updatedAt: string): InboxItem => ({
  key,
  source: 'github',
  kind: 'notification',
  title: key,
  url: 'https://github.com/acme/web/pull/3',
  updatedAt
})
const a = item('github:notification:1', '2026-11-07T08:00:00.000Z')
const b = item('jira:ticket:ABC-1', '2026-11-07T09:00:00.000Z')

describe('snoozeUntil', () => {
  it('is an hour later for 1h', () => {
    expect(snoozeUntil('1h', NOW)).toBe(NOW + 3_600_000)
  })

  it('is 09:00 of the next local day for tomorrow, whatever the hour now', () => {
    const tomorrow = new Date(2026, 10, 8, 9).getTime()
    expect(snoozeUntil('tomorrow', NOW)).toBe(tomorrow)
    expect(snoozeUntil('tomorrow', new Date(2026, 10, 7, 23, 59).getTime())).toBe(tomorrow)
    expect(snoozeUntil('tomorrow', new Date(2026, 10, 7, 0, 5).getTime())).toBe(tomorrow)
  })
})

describe('snooze, discard, restore', () => {
  it('records a snooze with its end and the item\'s last activity, leaving the input alone', () => {
    const before: Triage = {}
    const after = snooze(before, a, '1h', NOW)
    expect(after).toEqual({ [a.key]: { state: 'snoozed', until: NOW + 3_600_000, updatedAt: a.updatedAt, at: NOW } })
    expect(before).toEqual({})
  })

  it('records a discard, and replaces an earlier snooze of the item', () => {
    const snoozed = snooze({}, a, '1h', NOW)
    expect(discard(snoozed, a, NOW + 1)).toEqual({ [a.key]: { state: 'discarded', updatedAt: a.updatedAt, at: NOW + 1 } })
  })

  it('restores an item, and keeps the rest', () => {
    const both = discard(snooze({}, a, '1h', NOW), b, NOW)
    expect(restore(both, a.key)).toEqual({ [b.key]: { state: 'discarded', updatedAt: b.updatedAt, at: NOW } })
    expect(restore(both, 'jira:ticket:none')).toEqual(both)
  })
})

describe('visible', () => {
  const items = [a, b]

  it('shows everything when nothing was triaged', () => {
    expect(visible(items, {}, NOW)).toEqual(items)
  })

  it('hides a discarded item until it has newer activity', () => {
    const triage = discard({}, a, NOW)
    expect(visible(items, triage, NOW + 10 * DAY)).toEqual([b])
    expect(visible([{ ...a, updatedAt: '2026-11-07T08:00:01.000Z' }, b], triage, NOW)).toHaveLength(2)
  })

  it('hides a snoozed item until its time, or until it has newer activity', () => {
    const triage = snooze({}, a, '1h', NOW)
    expect(visible(items, triage, NOW + 3_599_999)).toEqual([b])
    expect(visible(items, triage, NOW + 3_600_000)).toEqual(items)
    expect(visible([{ ...a, updatedAt: '2026-11-07T10:00:00.000Z' }, b], triage, NOW)).toHaveLength(2)
  })

  it('keeps the order of the items', () => {
    expect(visible([b, a], discard({}, a, NOW), NOW)).toEqual([b])
    expect(visible([b, a], {}, NOW)).toEqual([b, a])
  })
})

describe('prune', () => {
  it('drops the entries triaged over 30 days ago, keeping the rest', () => {
    const triage = discard(discard(snooze({}, a, '1h', NOW), b, NOW - 29 * DAY), item('github:notification:old', a.updatedAt), NOW - 31 * DAY)
    expect(Object.keys(prune(triage, NOW)).sort()).toEqual([a.key, b.key].sort())
  })

  it('keeps a recent discard of an item that has been quiet for longer, so it does not come back', () => {
    const quiet = item('jira:ticket:OLD-1', new Date(NOW - 90 * DAY).toISOString())
    const triage = discard({}, quiet, NOW - DAY)
    expect(prune(triage, NOW)).toEqual(triage)
    expect(visible([quiet], prune(triage, NOW), NOW)).toEqual([])
  })
})

describe('parseTriage', () => {
  it('reads back what was stored', () => {
    const triage = discard(snooze({}, a, 'tomorrow', NOW), b, NOW)
    expect(parseTriage(JSON.parse(JSON.stringify(triage)))).toEqual(triage)
  })

  it('drops malformed entries and unknown keys, and strips extra fields', () => {
    const stored = {
      [a.key]: { state: 'snoozed', until: 5, updatedAt: a.updatedAt, at: 4, extra: true },
      [b.key]: { state: 'discarded', updatedAt: b.updatedAt, at: 4, until: 3 },
      'github:notification:2': { state: 'snoozed', updatedAt: a.updatedAt, at: 4 },
      'github:notification:8': { state: 'discarded', updatedAt: a.updatedAt },
      'github:notification:9': { state: 'discarded', updatedAt: a.updatedAt, at: 'now' },
      'github:notification:3': { state: 'snoozed', until: 'soon', updatedAt: a.updatedAt },
      'github:notification:4': { state: 'discarded', updatedAt: 'yesterday' },
      'github:notification:5': { state: 'later', updatedAt: a.updatedAt },
      'github:notification:6': 'discarded',
      'github:notification:7': null,
      'slack:message:1': { state: 'discarded', updatedAt: a.updatedAt }
    }
    expect(parseTriage(stored)).toEqual({
      [a.key]: { state: 'snoozed', until: 5, updatedAt: a.updatedAt, at: 4 },
      [b.key]: { state: 'discarded', updatedAt: b.updatedAt, at: 4 }
    })
  })

  it('reads anything that is not an object as no triage', () => {
    for (const value of [null, undefined, 'x', 3, [a]]) expect(parseTriage(value)).toEqual({})
  })
})
