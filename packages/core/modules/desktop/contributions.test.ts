import { describe, expect, it } from 'vitest'
import type { DesktopMainContribution } from '@nuxtbuilder/kit'
import {
  assertSingleAssistantPanel,
  assertUniqueNavItems,
  assertValidContributions,
  assertValidSettingsPages
} from './contributions'

const notes: DesktopMainContribution = {
  id: 'notes',
  entry: '/plugins/notes/main.ts',
  channels: ['plugin:notes:save', 'plugin:notes:list']
}
const clock: DesktopMainContribution = {
  id: 'clock',
  entry: '/plugins/clock/main.ts',
  channels: ['plugin:clock:now']
}

describe('assertValidContributions', () => {
  it('accepts an empty list', () => {
    expect(() => assertValidContributions([])).not.toThrow()
  })

  it('accepts contributions with distinct ids and channels', () => {
    expect(() => assertValidContributions([notes, clock])).not.toThrow()
  })

  it('rejects a duplicate plugin id, naming both entries', () => {
    const again = { ...notes, entry: '/other/notes/main.ts', channels: ['plugin:notes:other'] }
    expect(() => assertValidContributions([notes, again])).toThrow(
      /Duplicate desktop plugin id "notes".*\/plugins\/notes\/main\.ts.*\/other\/notes\/main\.ts/
    )
  })

  it('rejects a channel named for another plugin, such as the app\'s plugin:app:*', () => {
    const evil = { id: 'evil', entry: '/plugins/evil/main.ts', channels: ['plugin:app:changed'] }
    expect(() => assertValidContributions([evil])).toThrow(/"evil".*"plugin:app:changed".*plugin:evil:/)
  })

  it('rejects a channel declared by two plugins, naming both', () => {
    const intruder = { id: 'intruder', entry: '/plugins/intruder/main.ts', channels: ['plugin:notes:save'] }
    expect(() => assertValidContributions([notes, intruder])).toThrow(
      /Channel "plugin:notes:save" is declared by both "notes" and "intruder"/
    )
  })

  it('rejects a channel repeated inside one contribution', () => {
    const repeated = { ...clock, channels: ['plugin:clock:now', 'plugin:clock:now'] }
    expect(() => assertValidContributions([repeated])).toThrow(
      /Plugin "clock" declares channel "plugin:clock:now" more than once/
    )
  })

  it.each([
    ['a missing id', { entry: '/a.ts', channels: [] }],
    ['an empty entry', { id: 'a', entry: '', channels: [] }],
    ['non-array channels', { id: 'a', entry: '/a.ts', channels: 'plugin:a:x' }],
    ['a non-string channel', { id: 'a', entry: '/a.ts', channels: [1] }],
    ['a non-object item', 'notes']
  ])('rejects a malformed contribution: %s', (_label, item) => {
    expect(() => assertValidContributions([item as unknown as DesktopMainContribution])).toThrow(
      /Invalid desktop main contribution at index 0/
    )
  })
})

describe('assertValidContributions: plugin options', () => {
  const withOptions = (options: unknown): DesktopMainContribution =>
    ({ ...notes, options } as DesktopMainContribution)

  it('accepts JSON values, and undefined properties (which JSON drops)', () => {
    const options = {
      clientId: 'id',
      clientSecret: undefined,
      retries: 3,
      enabled: false,
      none: null,
      nested: { list: ['a', 1, { deep: true }] }
    }
    expect(() => assertValidContributions([withOptions(options)])).not.toThrow()
  })

  it.each([
    ['a function', { onReady: () => {} }, 'onReady', /a function/],
    ['a nested function', { auth: { refresh: () => {} } }, 'auth.refresh', /a function/],
    ['a value inside an array', { hosts: ['a', Symbol('b')] }, 'hosts[1]', /a symbol/],
    ['undefined inside an array', { hosts: ['a', undefined] }, 'hosts[1]', /undefined/],
    ['a bigint', { size: 10n }, 'size', /a bigint/],
    ['a non-finite number', { ratio: Number.NaN }, 'ratio', /NaN/],
    ['a Date', { since: new Date(0) }, 'since', /a Date/],
    ['a Map', { byId: new Map() }, 'byId', /a Map/]
  ])('rejects %s, naming the plugin and the option', (_label, options, path, what) => {
    let error: unknown
    try {
      assertValidContributions([withOptions(options)])
    } catch (caught) {
      error = caught
    }
    expect(error).toBeInstanceOf(Error)
    const { message } = error as Error
    expect(message).toContain(`Plugin "notes": option "${path}" cannot be serialized to JSON`)
    expect(message).toMatch(what)
  })

  it('rejects a circular value, naming the option', () => {
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(() => assertValidContributions([withOptions({ loop })])).toThrow(
      /Plugin "notes": option "loop\.self" cannot be serialized to JSON \(a circular reference\)/
    )
  })

  it.each([
    ['an array', []],
    ['a string', 'options'],
    ['null', null]
  ])('rejects options that are %s instead of an object', (_label, options) => {
    expect(() => assertValidContributions([withOptions(options)])).toThrow(
      /Plugin "notes": options must be a plain object/
    )
  })
})

describe('assertSingleAssistantPanel', () => {
  const panel = (id: string, label: string) => ({ id, label, component: `/plugins/${id}/Panel.vue` })

  it('accepts no panel or one', () => {
    expect(() => assertSingleAssistantPanel([])).not.toThrow()
    expect(() => assertSingleAssistantPanel([panel('ai-chat', 'Claude')])).not.toThrow()
  })

  it('rejects a second panel, naming both plugins', () => {
    expect(() => assertSingleAssistantPanel([panel('ai-chat', 'Claude'), panel('helper', 'Helper')])).toThrowError(
      /one assistant panel.*"ai-chat".*"helper"/
    )
  })
})

describe('assertValidSettingsPages', () => {
  const page = (id: string, label = 'Notes') => ({ id, label, component: `/plugins/${id}/Settings.vue` })

  it('accepts pages of different plugins', () => {
    expect(() => assertValidSettingsPages([page('notes'), page('clock', 'Clock')])).not.toThrow()
  })

  it('rejects a page named like a built-in section, naming the plugin', () => {
    expect(() => assertValidSettingsPages([page('appearance', 'Looks')])).toThrowError(
      /plugin "appearance".*Settings page.*built-in section "appearance"/
    )
  })

  it('rejects two pages with the same id, naming both', () => {
    expect(() => assertValidSettingsPages([page('notes'), page('notes', 'More notes')])).toThrowError(
      /"Notes".*"More notes".*"notes"/
    )
  })
})

describe('assertUniqueNavItems', () => {
  it('accepts items linking to different pages', () => {
    expect(() => assertUniqueNavItems([
      { id: 'notes', label: 'Notes', to: '/notes' },
      { id: 'notes', label: 'Archive', to: '/notes/archive' }
    ])).not.toThrow()
  })

  it('rejects two items linking to the same page, naming both', () => {
    expect(() => assertUniqueNavItems([
      { id: 'notes', label: 'Notes', to: '/notes' },
      { id: 'notes', label: 'All notes', to: '/notes' }
    ])).toThrow(/"\/notes".*"Notes".*"All notes".*"notes"/)
  })
})
