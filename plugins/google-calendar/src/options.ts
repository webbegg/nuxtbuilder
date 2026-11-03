import type { DesktopPluginOptionValues } from '@nuxtbuilder/kit/main'
import type { GoogleClient } from './session'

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

/** The OAuth client from the plugin options, or `undefined` when no client id is set. */
export function googleClientFrom(options: DesktopPluginOptionValues = {}): GoogleClient | undefined {
  const { clientId, clientSecret } = options
  if (!nonEmptyString(clientId)) return undefined
  return nonEmptyString(clientSecret) ? { clientId, clientSecret } : { clientId }
}
