// The access modes and the SDK permission options they turn into.
import { describe, expect, it } from 'vitest'
import { accessOptions, isAccessMode, DEFAULT_ACCESS_MODE } from './access'

describe('accessOptions', () => {
  it('supervised asks before commands and file changes', () => {
    expect(accessOptions('supervised')).toEqual({ permissionMode: 'default' })
  })

  it('auto-accept edits runs edits and asks before other actions', () => {
    expect(accessOptions('auto-accept-edits')).toEqual({ permissionMode: 'acceptEdits' })
  })

  it('full access skips every prompt', () => {
    expect(accessOptions('full-access')).toEqual({
      permissionMode: 'bypassPermissions',
      allowDangerouslySkipPermissions: true
    })
  })

  it.each([undefined, null, '', 'bypassPermissions', 'FULL-ACCESS', {}, 'toString', '__proto__'])(
    'falls back to supervised for %j',
    (mode) => {
      expect(accessOptions(mode)).toEqual({ permissionMode: 'default' })
    }
  )

  it('answers a copy, so a caller cannot change the modes', () => {
    const options = accessOptions('supervised')
    options.permissionMode = 'bypassPermissions'
    expect(accessOptions('supervised')).toEqual({ permissionMode: 'default' })
  })
})

describe('isAccessMode', () => {
  it('accepts the three modes only', () => {
    expect(['supervised', 'auto-accept-edits', 'full-access'].every(isAccessMode)).toBe(true)
    expect([undefined, 'default', 'toString', 1].some(isAccessMode)).toBe(false)
  })

  it('makes the safest mode the default', () => {
    expect(DEFAULT_ACCESS_MODE).toBe('supervised')
  })
})
