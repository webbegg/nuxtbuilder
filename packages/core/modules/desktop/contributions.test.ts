import { describe, expect, it } from 'vitest'
import type { DesktopMainContribution } from '@nuxtbuilder/kit'
import { assertValidContributions } from './contributions'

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
