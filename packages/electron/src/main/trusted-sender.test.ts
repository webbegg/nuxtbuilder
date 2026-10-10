import { describe, expect, it } from 'vitest'
import { isTrustedSender } from './trusted-sender'

const origin = 'http://127.0.0.1:40617'

describe('isTrustedSender', () => {
  it('accepts frames on the Nuxt origin', () => {
    expect(isTrustedSender('http://127.0.0.1:40617/some/page?x=1', origin)).toBe(true)
  })

  it('rejects other origins, ports and schemes', () => {
    expect(isTrustedSender('http://127.0.0.1:9999/', origin)).toBe(false)
    expect(isTrustedSender('https://example.com/', origin)).toBe(false)
    expect(isTrustedSender('file:///etc/passwd', origin)).toBe(false)
  })

  it('rejects missing or malformed frame URLs', () => {
    expect(isTrustedSender(undefined, origin)).toBe(false)
    expect(isTrustedSender('', origin)).toBe(false)
    expect(isTrustedSender('not a url', origin)).toBe(false)
  })
})
