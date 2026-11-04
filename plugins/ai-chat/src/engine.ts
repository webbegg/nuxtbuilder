// The chat engine: runs each turn of a chat through the Claude Agent SDK and pushes the
// turn's events to the chat page.
import { mkdir, stat } from 'node:fs/promises'
import type {
  Options,
  Query,
  SDKMessage,
  SDKUserMessage,
  SessionStore
} from '@anthropic-ai/claude-agent-sdk'
import { createTranslator, type AgentMessage, type ChatEvent, type TurnStatus } from './events'
import { errorMessage } from '@nuxtbuilder/kit/shared'
import type { TurnResult } from './chat'
import type { ModelOptions } from './models'
import { createTurnErrorExplainer } from './turn-errors'
import { chatFolder, claudeConfigFolder } from './paths'
import { toPrompt } from './user-message'
import { accessOptions } from './access'
import type { ChatLink } from './linking'
import type { PendingApprovals } from './pending-approvals'
import { workingFolderOf } from './workspace'
import { snapshot, turnChanges } from './checkpoint'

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
 * The agent's environment: the app's own, without the host session variables.
 * - With `apiKey`, it signs in with it, without other credentials, and keeps its local files
 *   in `configDirectory`.
 * - Without one, it signs in with the user's Claude Code login, as cclient does: no API key
 *   (it would take precedence over the login), and Claude Code's own config folder, where the
 *   login is kept.
 */
export function agentEnvironment(
  apiKey: string | undefined,
  configDirectory: string
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...process.env }
  for (const name of HOST_SESSION_VARIABLES) delete env[name]
  if (apiKey === undefined) {
    delete env.ANTHROPIC_API_KEY
    // The agent reads an empty one as a folder relative to the chat's working folder; unset,
    // it uses ~/.claude, where a chat's delete looks too (`userClaudeConfigFolder`).
    if (env.CLAUDE_CONFIG_DIR === '') delete env.CLAUDE_CONFIG_DIR
    return env
  }
  for (const name of OTHER_CREDENTIALS) delete env[name]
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
  /** Where each chat's SDK session is saved (see `chat-history.ts`). */
  sessions: ChatSessions
  /** The folder linked to each chat, if any (see `chat-history.ts`). */
  links: ChatLinks
  /** The approvals and questions the turns of linked chats wait on. */
  approvals: PendingApprovals
}

/** The folder linked to each chat, by chat id. */
export interface ChatLinks {
  /** The folder linked to `chatId` and its access mode, or `undefined` while it is unlinked. */
  linkOf(chatId: string): Promise<ChatLink | undefined>
}

/** The saved SDK session of each chat, by chat id. */
export interface ChatSessions {
  /** The store the SDK mirrors each session's transcript to, and resumes it from. */
  sessionStore: SessionStore
  /** The session the next turn of `chatId` resumes, if it has run one. */
  sessionOf(chatId: string): Promise<string | undefined>
  /** Saves that a turn of `chatId`, sent with `prompt`, started in session `sessionId`. */
  saveTurn(chatId: string, sessionId: string, prompt: string): Promise<void>
}

export function createChatEngine({
  query,
  emit,
  dataDirectory,
  readApiKey,
  sessions,
  links,
  approvals
}: ChatEngineDependencies) {
  /** Where the SDK keeps its local copy of each transcript (`CLAUDE_CONFIG_DIR`). */
  const configDirectory = claudeConfigFolder(dataDirectory)

  /**
   * The SDK options of an unlinked chat: no tools, and an empty folder of its own as the
   * working directory, so it never runs in the app's working directory.
   */
  async function unlinkedOptions(chatId: string, apiKey: string | undefined): Promise<Options> {
    const cwd = chatFolder(dataDirectory, chatId)
    await mkdir(cwd, { recursive: true })
    await mkdir(configDirectory, { recursive: true })
    return {
      cwd,
      tools: [],
      env: agentEnvironment(apiKey, configDirectory),
      // Neither the user's nor a folder's Claude settings apply.
      settingSources: [],
      includePartialMessages: true,
      // Mirrors the transcript to the plugin's storage, so the chat resumes after a restart.
      sessionStore: sessions.sessionStore
    }
  }

  /**
   * The SDK options of a chat linked to `link.folder`: it runs there (or in its own worktree)
   * with Claude Code's tools, in the chat's access mode, and `canUseTool` asks the user before
   * each action that mode doesn't allow. Throws when the folder is gone.
   */
  async function linkedOptions(
    link: ChatLink,
    apiKey: string | undefined,
    canUseTool: NonNullable<Options['canUseTool']>
  ): Promise<Options> {
    const folder = workingFolderOf(link)
    const isFolder = await stat(folder).then(
      (info) => info.isDirectory(),
      () => false
    )
    if (!isFolder) throw new Error(`The linked folder ${folder} is not available.`)
    await mkdir(configDirectory, { recursive: true })
    return {
      cwd: folder,
      tools: { type: 'preset', preset: 'claude_code' },
      ...accessOptions(link.access),
      canUseTool,
      env: agentEnvironment(apiKey, configDirectory),
      // Neither the user's nor the folder's Claude settings apply: their allow rules and hooks
      // would run actions without an approval card.
      settingSources: [],
      includePartialMessages: true,
      sessionStore: sessions.sessionStore
    }
  }

  /** The chats the engine knows, by chat id: each one's running turn, if any. */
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
    let ended!: () => void
    session.ended = new Promise<void>((resolve) => (ended = resolve))
    // With images, the message is a stream the SDK reads until the turn is over.
    let endInput = () => {}
    const turnOver = new Promise<void>((resolve) => (endInput = resolve))

    let apiKey: string | undefined
    // An error says why the turn failed (a bad key, a rate limit...), for the way the turn
    // signs in, known once the key is read.
    let errors = createTurnErrorExplainer()
    // The key never reaches the page, even when an error repeats it.
    const errorText = (text: string) => (apiKey ? redact(text, apiKey) : text)
    // A linked folder's snapshot before the turn, to list the files the turn changes.
    let checkpoint: { folder: string; before: string | null } | undefined
    // Whether the turn already said why it failed.
    let failed = false
    const emitEvent = (event: ChatEvent) => {
      if (event.type === 'error') failed = true
      emit(
        chatId,
        event.type === 'error' ? { ...event, text: errorText(errors.explain(event.text)) } : event
      )
    }

    /** Streams the agent's reply; resolves with `error` when it reported a failure. */
    async function run(): Promise<TurnStatus> {
      // Without a key, the turn runs on the user's Claude Code login.
      apiKey = await readApiKey()
      errors = createTurnErrorExplainer(apiKey === undefined ? 'claude-code' : 'api-key')
      const link = await links.linkOf(chatId)
      const options = link
        ? await linkedOptions(link, apiKey, approvals.canUseTool(chatId, emitEvent))
        : await unlinkedOptions(chatId, apiKey)
      if (controller.signal.aborted) return 'stopped'

      // The chat's saved session, so the agent keeps its context.
      const sessionId = await sessions.sessionOf(chatId)
      if (controller.signal.aborted) return 'stopped'
      if (link) {
        // A chat in its own worktree changes the worktree's files.
        const folder = workingFolderOf(link)
        checkpoint = { folder, before: await snapshot(folder) }
      }
      const resume = sessionId === undefined ? {} : { resume: sessionId }
      const translate = createTranslator()
      let status: TurnStatus = 'completed'
      for await (const message of query({
        prompt: toPrompt(prompt, images, turnOver),
        options: { ...options, ...model, ...resume, abortController: controller }
      })) {
        // Saves the chat, and the session its next turn resumes.
        if (message.type === 'system' && message.subtype === 'init') {
          await sessions.saveTurn(chatId, message.session_id, prompt)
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
      // Stopping makes the agent fail: that is no error to show. Nor is the agent exiting after
      // it reported a failed result: the turn already said why.
      if (!controller.signal.aborted && !failed) emitEvent({ type: 'error', text: errorMessage(error) })
    }
    endInput()
    // Nothing the turn asked can run once it has ended.
    approvals.denyChat(chatId)
    const changes = checkpoint && (await turnChanges(checkpoint.folder, checkpoint.before))
    if (changes) emitEvent(changes)
    if (controller.signal.aborted) status = 'stopped'
    session.turn = undefined
    emitEvent({ type: 'turn-end', at: Date.now(), status })
    ended()
    return { status }
  }

  /**
   * Stops the running turn of `chatId`, if any: its pending approvals are denied and the turn
   * ends as stopped.
   */
  function stop(chatId: string): void {
    approvals.denyChat(chatId)
    chats.get(chatId)?.turn?.abort()
  }

  /** Stops the running turn of `chatId`, if any, and resolves once it has ended. */
  async function end(chatId: string): Promise<void> {
    approvals.denyChat(chatId)
    const session = chats.get(chatId)
    if (!session?.turn) return
    session.turn.abort()
    await session.ended
  }

  /** Stops every running turn, denying every pending approval. */
  function stopAll(): void {
    approvals.denyAll()
    for (const session of chats.values()) session.turn?.abort()
  }

  /** Whether a turn of `chatId` is running. */
  const isRunning = (chatId: string): boolean => chats.get(chatId)?.turn !== undefined

  return { send, stop, end, stopAll, isRunning }
}

/** `text` with every occurrence of `secret` replaced. */
export const redact = (text: string, secret: string): string => text.split(secret).join('[redacted]')

/** What the engine keeps of one chat. */
interface ChatSession {
  /** Aborts the running turn; unset when no turn runs. */
  turn?: AbortController
  /** Resolves once the latest turn has ended. */
  ended?: Promise<void>
}
