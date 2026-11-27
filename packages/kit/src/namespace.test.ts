import { describe, expect, it } from 'vitest'
import {
  assertChannels,
  assertPluginId,
  createNamespace,
  isPluginId,
  toCamelCase,
  toPascalCase
} from './namespace'

describe('isPluginId', () => {
  it('says whether a value is a plugin id', () => {
    expect(['hello', 'my-notes', 'a1'].map(isPluginId)).toEqual([true, true, true])
    expect(['', 'Chat', 'my_notes', '-a', 1, undefined].map(isPluginId)).toEqual([false, false, false, false, false, false])
  })
})

describe('assertPluginId', () => {
  it.each(['hello', 'my-notes', 'a1', 'a-1-b2'])('accepts %s', (id) => {
    expect(() => assertPluginId(id)).not.toThrow()
  })

  it.each([
    '',
    'Hello',
    'my_notes',
    '1abc',
    '-abc',
    'abc-',
    'a--b',
    'a b',
    'a/b',
    'a:b'
  ])('rejects %j and names the plugin in the error', (id) => {
    expect(() => assertPluginId(id)).toThrowError(
      new RegExp(`Invalid desktop plugin id ${JSON.stringify(id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
    )
  })

  it('rejects non-string ids', () => {
    expect(() => assertPluginId(undefined)).toThrowError(/Invalid desktop plugin id/)
    expect(() => assertPluginId(42)).toThrowError(/Invalid desktop plugin id/)
  })
})

describe('case helpers', () => {
  it('converts a kebab-case id to PascalCase', () => {
    expect(toPascalCase('hello')).toBe('Hello')
    expect(toPascalCase('my-notes')).toBe('MyNotes')
    expect(toPascalCase('a-1-b2')).toBe('A1B2')
  })

  it('converts a kebab-case id to camelCase', () => {
    expect(toCamelCase('hello')).toBe('hello')
    expect(toCamelCase('my-notes')).toBe('myNotes')
  })
})

describe('createNamespace', () => {
  it('derives every namespace from the id', () => {
    const ns = createNamespace('my-notes')
    expect(ns.id).toBe('my-notes')
    expect(ns.apiPrefix).toBe('/api/_my-notes/')
    expect(ns.pagePrefix).toBe('/my-notes/')
    expect(ns.componentPrefix).toBe('MyNotes')
    expect(ns.configKey).toBe('myNotes')
    expect(ns.channel('save')).toBe('plugin:my-notes:save')
  })

  it('validates the id', () => {
    expect(() => createNamespace('Bad_Id')).toThrowError(/Invalid desktop plugin id "Bad_Id"/)
  })

  it('rejects an invalid channel name and names the plugin', () => {
    const ns = createNamespace('hello')
    expect(() => ns.channel('Bad')).toThrowError(/"hello".*channel name "Bad"/)
    expect(() => ns.channel('')).toThrowError(/channel name/)
    expect(() => ns.channel('a:b')).toThrowError(/channel name/)
  })

  it('accepts camelCase and hyphenated channel names', () => {
    const ns = createNamespace('hello')
    expect(ns.channel('getItem')).toBe('plugin:hello:getItem')
    expect(ns.channel('get-item')).toBe('plugin:hello:get-item')
  })
})

describe('assertChannels', () => {
  it('accepts channels in the plugin namespace', () => {
    expect(() =>
      assertChannels('hello', ['plugin:hello:ping', 'plugin:hello:getItem'])
    ).not.toThrow()
  })

  it('accepts an empty list', () => {
    expect(() => assertChannels('hello', [])).not.toThrow()
  })

  it('rejects a channel of another namespace', () => {
    expect(() => assertChannels('hello', ['plugin:other:ping'])).toThrowError(
      /"hello".*"plugin:other:ping".*plugin:hello:/
    )
  })

  it('rejects a channel without the plugin prefix', () => {
    expect(() => assertChannels('hello', ['ping'])).toThrowError(/"hello".*"ping"/)
  })

  it('rejects an invalid channel name', () => {
    expect(() => assertChannels('hello', ['plugin:hello:Ping'])).toThrowError(
      /"hello".*"plugin:hello:Ping"/
    )
    expect(() => assertChannels('hello', ['plugin:hello:'])).toThrowError(/"hello"/)
  })

  it('rejects duplicate channels', () => {
    expect(() =>
      assertChannels('hello', ['plugin:hello:ping', 'plugin:hello:ping'])
    ).toThrowError(/"hello".*duplicate.*"plugin:hello:ping"/i)
  })

  it('rejects a non-array or non-string entries', () => {
    expect(() => assertChannels('hello', 'plugin:hello:ping' as unknown as string[])).toThrowError(
      /"hello".*array/
    )
    expect(() => assertChannels('hello', [1 as unknown as string])).toThrowError(/"hello"/)
  })
})
