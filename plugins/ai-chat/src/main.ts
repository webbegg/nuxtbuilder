import { query } from '@anthropic-ai/claude-agent-sdk'
import { defineDesktopMain, type DesktopMainRegister } from '@nuxtbuilder/kit/main'
import { API_KEY_CHANNELS, apiKeyProblem, type ApiKeyStatus } from './api-key'
import {
  CHAT_CHANNELS,
  isChatId,
  sendRequestProblem,
  type ChatPush,
  type SendRequest
} from './chat'
import { createChatHistory } from './chat-history'
import { createChatEngine, type AgentQuery } from './engine'
import { HISTORY_CHANNELS } from './history'

export type { AgentQuery } from './engine'

/** The `secrets` key the user's Anthropic API key is stored under. */
const API_KEY_SECRET = 'anthropic-api-key'

/** What the main module is built from: the SDK's `query`, which tests replace with a fake. */
export interface AiChatMainDependencies {
  query: AgentQuery
}

/**
 * The plugin's main module, built on `query`. It keeps the user's Anthropic API key in the
 * plugin's encrypted `secrets` and lets Settings set, replace and remove it; no channel ever
 * answers the key: each one answers only whether a key is set (`ApiKeyStatus`). It runs the
 * chat's turns through the Claude Agent SDK and pushes their events to the chat page.
 */
export const createAiChatMain = ({ query }: AiChatMainDependencies): DesktopMainRegister =>
  defineDesktopMain(({ handle, onStop, secrets, storage, push, dataDirectory }) => {
    const status = async (): Promise<ApiKeyStatus> => ({
      set: (await secrets.get(API_KEY_SECRET)) !== undefined
    })

    handle(API_KEY_CHANNELS.status, () => status())

    handle(API_KEY_CHANNELS.set, async (_event, key) => {
      // The key comes from the renderer: check it, and never echo it in an error.
      const problem = apiKeyProblem(key)
      if (problem !== undefined || typeof key !== 'string') {
        throw new Error(`Plugin "ai-chat" cannot store the API key: ${problem}`)
      }
      await secrets.set(API_KEY_SECRET, key.trim())
      return status()
    })

    handle(API_KEY_CHANNELS.remove, async () => {
      await secrets.delete(API_KEY_SECRET)
      return status()
    })

    // Every chat is saved in the plugin's storage (see `chat-history.ts`).
    const history = createChatHistory({ storage, dataDirectory })

    const engine = createChatEngine({
      query,
      dataDirectory,
      sessions: history,
      readApiKey: () => secrets.get(API_KEY_SECRET),
      emit: (chatId, event) => push(CHAT_CHANNELS.event, { chatId, event } satisfies ChatPush)
    })

    handle(CHAT_CHANNELS.send, (_event, request) => {
      const problem = sendRequestProblem(request)
      if (problem !== undefined) {
        throw new Error(`Plugin "ai-chat" cannot send the message: ${problem}`)
      }
      const { chatId, prompt, images } = request as SendRequest
      return engine.send(chatId, prompt, images)
    })

    handle(CHAT_CHANNELS.stop, (_event, chatId) => {
      if (!isChatId(chatId)) {
        throw new Error('Plugin "ai-chat" cannot stop the reply: the chat id is invalid.')
      }
      engine.stop(chatId)
    })

    /** `chatId`, checked to be a chat id, or an error saying `action` is refused. */
    const checkedChatId = (chatId: unknown, action: string): string => {
      if (!isChatId(chatId)) {
        throw new Error(`Plugin "ai-chat" cannot ${action}: the chat id is invalid.`)
      }
      return chatId
    }

    handle(HISTORY_CHANNELS.list, () => history.list())

    handle(HISTORY_CHANNELS.open, (_event, chatId) =>
      history.open(checkedChatId(chatId, 'open the chat'))
    )

    handle(HISTORY_CHANNELS.delete, async (_event, chatId) => {
      const id = checkedChatId(chatId, 'delete the chat')
      // A running turn would keep writing the chat's transcript.
      await engine.end(id)
      await history.remove(id)
    })

    // A turn's agent runs as a child process: end every turn with the app.
    onStop(() => engine.stopAll())
  })

export default createAiChatMain({ query })
