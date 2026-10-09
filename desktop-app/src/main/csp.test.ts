import { describe, expect, it } from 'vitest'
import { CONTENT_SECURITY_POLICY, withCsp } from './csp'

const origin = 'http://127.0.0.1:40617'

describe('CONTENT_SECURITY_POLICY', () => {
  it('allows only the app origin and never eval', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'")
    expect(CONTENT_SECURITY_POLICY).toContain("connect-src 'self'")
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'")
    expect(CONTENT_SECURITY_POLICY).not.toContain('unsafe-eval')
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:/)
  })
})

describe('withCsp', () => {
  it('adds the policy to responses from the app origin', () => {
    const headers = withCsp({ 'content-type': ['text/html'] }, `${origin}/page`, origin)
    expect(headers['Content-Security-Policy']).toEqual([CONTENT_SECURITY_POLICY])
    expect(headers['content-type']).toEqual(['text/html'])
  })

  it('replaces any policy the server already sent, whatever its casing', () => {
    const headers = withCsp({ 'content-security-policy': ['default-src *'] }, `${origin}/`, origin)
    expect(
      Object.keys(headers).filter((k) => k.toLowerCase() === 'content-security-policy')
    ).toEqual(['Content-Security-Policy'])
    expect(headers['Content-Security-Policy']).toEqual([CONTENT_SECURITY_POLICY])
  })

  it('leaves responses from other origins untouched', () => {
    const original = { 'content-type': ['text/html'] }
    expect(withCsp(original, 'https://example.com/', origin)).toEqual(original)
    expect(withCsp(original, 'not a url', origin)).toEqual(original)
  })

  it('handles missing headers', () => {
    expect(withCsp(undefined, `${origin}/`, origin)).toEqual({
      'Content-Security-Policy': [CONTENT_SECURITY_POLICY]
    })
  })
})
