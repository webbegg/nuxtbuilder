// The chat's channels and what travels on them, shared by the main module and the chat page,
// so it stays free of Nuxt, Node and Electron imports.
import type { ChatEvent, TurnStatus } from './events'
import type { ModelSettings } from './models'
import { imagesProblem } from './user-message'

export const CHAT_CHANNELS = {
  /** Runs one turn of a chat (`SendRequest`); answers the `TurnResult` once the turn ends. */
  send: 'plugin:ai-chat:send',
  /** Stops the running turn of the chat whose id it is given, if any. */
  stop: 'plugin:ai-chat:stop',
  /** Push channel: every `ChatEvent` of every chat, as a `ChatPush`. */
  event: 'plugin:ai-chat:event'
} as const

/**
 * What `send` takes: the chat the turn belongs to and the user's message, with the images
 * attached to it as base64 data URLs and, optionally, the picked model and effort (only listed
 * values pass).
 */
export interface SendRequest {
  chatId: string
  prompt: string
  images?: string[]
  settings?: ModelSettings
}

/** What `send` answers once the turn has ended. */
export interface TurnResult {
  status: TurnStatus
}

/** One event pushed on the event channel, with the chat it belongs to. */
export interface ChatPush {
  chatId: string
  event: ChatEvent
}

/** The longest message accepted, in characters. */
export const MAX_PROMPT_LENGTH = 100_000

/**
 * Whether `value` is a chat id: 1 to 64 letters, digits, `-` or `_`. A chat id names the
 * chat's folder, so nothing else (no `/`, no `.`) is accepted.
 */
export const isChatId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value)

/** A new random chat id (32 hex digits). Works without a secure context, unlike `randomUUID`. */
export const newChatId = (): string =>
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')

/**
 * Why `value` is not a `SendRequest`, or `undefined` when it is: an object holding a chat id
 * (`isChatId`), a prompt at most `MAX_PROMPT_LENGTH` long and images `imagesProblem`
 * accepts; the prompt may be blank only when images are attached.
 */
export function sendRequestProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return 'The request must be an object.'
  const { chatId, prompt, images } = value as Partial<Record<keyof SendRequest, unknown>>
  if (!isChatId(chatId)) return 'The chat id is invalid.'
  if (typeof prompt !== 'string') return 'The message must be text.'
  const problem = imagesProblem(images)
  if (problem !== undefined) return problem
  if (prompt.trim() === '' && !(Array.isArray(images) && images.length > 0)) {
    return 'The message is empty.'
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return `The message is too long (at most ${MAX_PROMPT_LENGTH} characters).`
  }
  return undefined
}
