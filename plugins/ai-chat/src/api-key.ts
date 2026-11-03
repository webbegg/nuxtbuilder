// The Anthropic API key as Settings and the chat page see it, and the channels that read and
// change it. Shared by the main module and the renderer, so it stays free of Nuxt and Electron
// imports. The key itself never leaves the main process: every channel answers only whether
// one is set.

export const API_KEY_CHANNELS = {
  /** Answers the `ApiKeyStatus`. */
  status: 'plugin:ai-chat:api-key',
  /** Stores the key it is given, replacing any; answers the `ApiKeyStatus`. */
  set: 'plugin:ai-chat:set-api-key',
  /** Removes the stored key, if any; answers the `ApiKeyStatus`. */
  remove: 'plugin:ai-chat:remove-api-key'
} as const

/** Whether an API key is set. It never carries the key. */
export interface ApiKeyStatus {
  set: boolean
}

/** The longest key accepted; Anthropic's keys are about a hundred characters. */
export const API_KEY_MAX_LENGTH = 512

/**
 * Why `value` is not an acceptable API key, or `undefined` when it is, once trimmed: a string
 * of printable ASCII characters with no space inside, at most `API_KEY_MAX_LENGTH` long. The
 * reason never repeats the value.
 */
export function apiKeyProblem(value: unknown): string | undefined {
  if (typeof value !== 'string') return 'The API key must be text.'
  const key = value.trim()
  if (key === '') return 'Enter an API key.'
  if (key.length > API_KEY_MAX_LENGTH) {
    return `The API key is too long (at most ${API_KEY_MAX_LENGTH} characters).`
  }
  if (!/^[\x21-\x7E]+$/.test(key)) {
    return 'The API key can only hold letters, digits and symbols, with no spaces.'
  }
  return undefined
}

/**
 * What the renderer knows of the key: `set`, `missing`, or `unavailable` outside the desktop
 * app (a plain browser tab), where the main process cannot be reached.
 */
export type ApiKeyState = 'set' | 'missing' | 'unavailable'

/** Reads the `ApiKeyState` through `invoke` (`useDesktop()?.invoke`); a failed call rejects. */
export async function loadApiKeyState(
  invoke: ((channel: typeof API_KEY_CHANNELS.status) => Promise<unknown>) | undefined
): Promise<ApiKeyState> {
  if (!invoke) return 'unavailable'
  return apiKeyStateFrom(await invoke(API_KEY_CHANNELS.status))
}

/** The state an API key channel's answer (an `ApiKeyStatus`) gives; anything else is `missing`. */
export const apiKeyStateFrom = (answer: unknown): 'set' | 'missing' =>
  typeof answer === 'object' && answer !== null && (answer as Partial<ApiKeyStatus>).set === true
    ? 'set'
    : 'missing'
