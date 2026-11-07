// One-off answers for other plugins (such as a day briefing): a system prompt and a prompt in,
// Claude's answer out, on the same Anthropic connection as the chat. Shared by the main module
// and the pages that ask, so it stays free of Nuxt, Node and Electron imports.

export const ASK_CHANNELS = {
  /** Runs one answer (`AskRequest`) with no tools; answers the `AskResult` once it is done. */
  ask: 'plugin:ai-chat:ask'
} as const

/**
 * What `ask` takes: the system prompt and the prompt, the session of an earlier answer to
 * resume (so a follow-up keeps its context) and a JSON schema the answer must match.
 */
export interface AskRequest {
  system: string
  prompt: string
  session?: string
  schema?: Record<string, unknown>
}

/** What `ask` answers: the text, its session, and the output matching the schema, if asked. */
export interface AskResult {
  text: string
  session: string
  structured?: unknown
}

/** How long an answer may take, in milliseconds, before `ask` gives up on it: 3 minutes. */
export const ASK_DEADLINE_MS = 180_000

/** The longest prompt accepted, in characters: a briefing carries a day of messages. */
export const MAX_ASK_PROMPT_LENGTH = 200_000

/** Why `value` is not an `AskRequest`, or `undefined` when it is. */
export function askRequestProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return 'The request must be an object.'
  const { system, prompt, session, schema } = value as Partial<Record<keyof AskRequest, unknown>>
  if (typeof system !== 'string') return 'The system prompt must be text.'
  if (typeof prompt !== 'string') return 'The prompt must be text.'
  if (prompt.trim() === '') return 'The prompt is empty.'
  if (system.length + prompt.length > MAX_ASK_PROMPT_LENGTH) {
    return `The prompt is too long (at most ${MAX_ASK_PROMPT_LENGTH} characters).`
  }
  if (session !== undefined && !(typeof session === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(session))) {
    return 'The session id is invalid.'
  }
  if (schema !== undefined && (typeof schema !== 'object' || schema === null || Array.isArray(schema))) {
    return 'The schema must be an object.'
  }
  return undefined
}
