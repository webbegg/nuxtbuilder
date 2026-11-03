import { describe, expect, it } from 'vitest'
import { errorMessage as fromMain } from './main'
import { errorMessage as fromShared } from './shared'

describe.each([
  ['@nuxtbuilder/kit/main', fromMain],
  ['@nuxtbuilder/kit/shared', fromShared]
])('errorMessage from %s', (_entry, errorMessage) => {
  it('returns the message of an Error', () => {
    expect(errorMessage(new TypeError('The token expired'))).toBe('The token expired')
  })

  it('returns a thrown string as it is', () => {
    expect(errorMessage('offline')).toBe('offline')
  })

  it('turns a value that is neither into text', () => {
    expect(errorMessage(404)).toBe('404')
    expect(errorMessage(null)).toBe('null')
    expect(errorMessage(undefined)).toBe('undefined')
    expect(errorMessage({ code: 'EACCES' })).toBe('[object Object]')
  })
})
