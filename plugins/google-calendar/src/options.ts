import type { DesktopPluginOptionValues, OAuthClient } from '@nuxtbuilder/kit/main'

/**
 * The plugin's options, set by the app in its `nuxt.config` under `googleCalendar`. They
 * reach the main module only (never the page code), so the client secret is not exposed
 * to the renderer.
 */
export interface GoogleCalendarOptions {
  /** The Google Cloud "Desktop app" OAuth client id; without it, sign-in is not configured. */
  clientId?: string
  /** The client's secret. Google documents a Desktop-app secret as not confidential. */
  clientSecret?: string
}

const nonEmptyString = (value: unknown): value is string => typeof value === 'string' && value !== ''

const trimmed = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

/**
 * The OAuth client entered in Settings, from the renderer: a non-empty client id and an optional
 * secret, both trimmed (an empty secret is left out). Throws for anything else.
 */
export function clientFromInput(input: unknown): OAuthClient {
  const { clientId, clientSecret } = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const id = trimmed(clientId)
  if (!id || (clientSecret !== undefined && typeof clientSecret !== 'string')) {
    throw new Error('The Google OAuth client needs a client id, and its secret must be text.')
  }
  const secret = trimmed(clientSecret)
  return secret ? { clientId: id, clientSecret: secret } : { clientId: id }
}

/** The OAuth client stored from Settings (JSON), or `undefined` when none or unreadable. */
export function storedClientFrom(value: string | undefined): OAuthClient | undefined {
  if (value === undefined) return undefined
  try {
    return clientFromInput(JSON.parse(value))
  } catch {
    return undefined
  }
}

/**
 * The Google Cloud "Desktop app" OAuth client from the plugin options, or `undefined` when no
 * client id is set. Its secret is not confidential and may ship.
 */
export function googleClientFrom(options: DesktopPluginOptionValues = {}): OAuthClient | undefined {
  const { clientId, clientSecret } = options
  if (!nonEmptyString(clientId)) return undefined
  return nonEmptyString(clientSecret) ? { clientId, clientSecret } : { clientId }
}
