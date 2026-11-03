// The chat engine: runs each turn of a chat through the Claude Agent SDK and pushes the
// turn's events to the chat page.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Options, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { createTranslator, type AgentMessage, type ChatEvent, type TurnStatus } from './events'
import { errorMessage } from '@nuxtbuilder/kit/shared'
import type { TurnResult } from './chat'
import type { ModelOptions } from './models'
import { createTurnErrorExplainer } from './turn-errors'
import { toPrompt } from './user-message'

/**
 * Set when the app is launched from inside a Claude Code session (as in development): the
 * agent would join that session. From cclient's `claude.js`, plus the entry point, which the
 * SDK sets for its own agent when it is unset.
 */
const HOST_SESSION_VARIABLES = [
  'CLAUDECODE',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_HOST_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_PID',
  'CLAUDE_AGENT_SDK_VERSION'
]

/** Credentials the agent would use instead of the user's API key. */
const OTHER_CREDENTIALS = ['ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']

/**
 * The agent's environment: the app's own, without the host session variables and other
 * credentials, signed in with `apiKey` and keeping its local files in `configDirectory`.
 */
export function agentEnvironment(
  apiKey: string,
  configDirectory: string
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env }
  for (const name of [...HOST_SESSION_VARIABLES, ...OTHER_CREDENTIALS]) delete env[name]
  env.ANTHROPIC_API_KEY = apiKey
  env.CLAUDE_CONFIG_DIR = configDirectory
  return env
}

/**
 * The SDK's `query`, as the engine uses it; tests pass a fake. A text prompt runs a turn; a
 * prompt that sends no message keeps a session open to list its models.
 */
export type AgentQuery = (params: {
  prompt: string | AsyncIterable<SDKUserMessage>
  options: Options
}) => AsyncIterable<SDKMessage> & Pick<Query, 'supportedModels'>

export interface ChatEngineDependencies {
  query: AgentQuery
  /** Sends one event of a chat to the page. */
  emit: (chatId: string, event: ChatEvent) => void
  /** The plugin's data directory: chat folders and the SDK's local transcripts go there. */
  dataDirectory: string
  /** Reads the user's Anthropic API key; `undefined` when none is set. */
  readApiKey: () => Promise<string | undefined>
}

export function createChatEngine({
  query,
  emit,
  dataDirectory,
  readApiKey
}: ChatEngineDependencies) {
  /** Where the SDK keeps its local copy of each transcript (`CLAUDE_CONFIG_DIR`). */
  const configDirectory = join(dataDirectory, 'claude')

  /**
   * The SDK options of an unlinked chat: no tools, and an empty folder of its own as the
   * working directory, so it never runs in the app's working directory.
   */
  async function unlinkedOptions(chatId: string, apiKey: string): Promise<Options> {
    const cwd = join(dataDirectory, 'chats', chatId)
    await mkdir(cwd, { recursive: true })
    await mkdir(configDirectory, { recursive: true })
    return {
      cwd,
      tools: [],
      env: agentEnvironment(apiKey, configDirectory),
      // Neither the user's nor a folder's Claude settings apply.
      settingSources: [],
      includePartialMessages: true
    }
  }

  /**
   * The chats the engine knows, by chat id: each one's running turn, if any, and the SDK
   * session its next turn resumes.
   */
  const chats = new Map<string, ChatSession>()
  const chat = (chatId: string): ChatSession => {
    let session = chats.get(chatId)
    if (!session) chats.set(chatId, (session = {}))
    return session
  }

  /**
   * Runs one turn of `chatId` with the user's `prompt` and the `images` attached to it,
   * pushing its events from `turn-start` to `turn-end`; resolves with how it ended. A chat
   * runs one turn at a time. `model` holds the picked model's options (`modelOptions`); none
   * lets the SDK use its defaults.
   */
  async function send(
    chatId: string,
    prompt: string,
    images: string[] = [],
    model: ModelOptions = {}
  ): Promise<TurnResult> {
    const session = chat(chatId)
    if (session.turn) throw new Error('A reply is already running in this chat.')
    const controller = new AbortController()
    session.turn = controller
    // With images, the message is a stream the SDK reads until the turn is over.
    let endInput = () => {}
    const turnOver = new Promise<void>((resolve) => (endInput = resolve))

    let apiKey: string | undefined
    // An error says why the turn failed (a bad key, a rate limit...).
    const errors = createTurnErrorExplainer()
    // The key never reaches the page, even when an error repeats it.
    const errorText = (text: string) => (apiKey ? redact(text, apiKey) : text)
    const emitEvent = (event: ChatEvent) =>
      emit(
        chatId,
        event.type === 'error' ? { ...event, text: errorText(errors.explain(event.text)) } : event
      )

    /** Streams the agent's reply; resolves with `error` when it reported a failure. */
    async function run(): Promise<TurnStatus> {
      apiKey = await readApiKey()
      if (apiKey === undefined) {
        emitEvent({ type: 'error', text: 'Add your Anthropic API key in Settings to chat.' })
        return 'error'
      }
      const options = await unlinkedOptions(chatId, apiKey)
      if (controller.signal.aborted) return 'stopped'

      const resume = session.sessionId === undefined ? {} : { resume: session.sessionId }
      const translate = createTranslator()
      let status: TurnStatus = 'completed'
      for await (const message of query({
        prompt: toPrompt(prompt, images, turnOver),
        options: { ...options, ...model, ...resume, abortController: controller }
      })) {
        // The session the next turn of this chat resumes.
        if (message.type === 'system' && message.subtype === 'init') {
          session.sessionId = message.session_id
        }
        errors.observe(message)
        for (const event of translate(message as AgentMessage)) {
          if (event.type === 'error') status = 'error'
          emitEvent(event)
        }
      }
      return status
    }

    emitEvent({ type: 'turn-start', at: Date.now() })
    let status: TurnStatus
    try {
      status = await run()
    } catch (error) {
      status = 'error'
      // Stopping makes the agent fail: that is no error to show.
      if (!controller.signal.aborted) emitEvent({ type: 'error', text: errorMessage(error) })
    }
    endInput()
    if (controller.signal.aborted) status = 'stopped'
    session.turn = undefined
    emitEvent({ type: 'turn-end', at: Date.now(), status })
    return { status }
  }

  /** Stops the running turn of `chatId`, if any: the turn ends as stopped. */
  function stop(chatId: string): void {
    chats.get(chatId)?.turn?.abort()
  }

  /** Stops every running turn. */
  function stopAll(): void {
    for (const session of chats.values()) session.turn?.abort()
  }

  return { send, stop, stopAll }
}

/** `text` with every occurrence of `secret` replaced. */
export const redact = (text: string, secret: string): string => text.split(secret).join('[redacted]')

/** What the engine keeps of one chat. */
interface ChatSession {
  /** Aborts the running turn; unset when no turn runs. */
  turn?: AbortController
  /** The SDK session the chat's next turn resumes, once a turn has started one. */
  sessionId?: string
}
