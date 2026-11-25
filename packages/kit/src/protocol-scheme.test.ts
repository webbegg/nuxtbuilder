import { describe, expect, it } from 'vitest'
import { checkProtocolScheme } from './shared'

describe('checkProtocolScheme: types', () => {
  it('refuses a value that is not a string, even one that reads as a scheme', () => {
    for (const value of [null, ['notes'], 42, { toString: () => 'notes' }]) {
      expect(() => checkProtocolScheme(value as unknown as string)).toThrow(/desktop\.protocol/)
    }
  })
})

describe('checkProtocolScheme', () => {
  it('accepts a URL scheme of its own', () => {
    for (const scheme of ['notes', 'acme-notes', 'notes2', 'com.acme.notes']) {
      expect(() => checkProtocolScheme(scheme)).not.toThrow()
    }
  })

  it("refuses an invalid scheme, or one the system or the web owns", () => {
    for (const scheme of ['', 'Notes', '2notes', 'no tes', 'notes:', 'http', 'https', 'file', 'mailto', 'javascript', 'data', 'about', 'chrome', 'devtools']) {
      expect(() => checkProtocolScheme(scheme), scheme).toThrow(/desktop\.protocol/)
    }
  })
})
