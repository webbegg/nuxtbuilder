type ResponseHeaders = Record<string, string[] | string>

// Nuxt emits inline scripts (runtime config, importmap) and inline styles,
// so 'unsafe-inline' is required for both; eval and remote hosts stay blocked.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ')

function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin
  } catch {
    return undefined
  }
}

/** Returns the response headers with our CSP applied when the response comes from the app origin. */
export function withCsp(
  headers: ResponseHeaders | undefined,
  url: string,
  appOrigin: string
): ResponseHeaders {
  const base = headers ?? {}
  if (originOf(url) !== appOrigin) return base

  const result: ResponseHeaders = {}
  for (const [key, value] of Object.entries(base)) {
    if (key.toLowerCase() !== 'content-security-policy') result[key] = value
  }
  result['Content-Security-Policy'] = [CONTENT_SECURITY_POLICY]
  return result
}
