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
import { createChatEngine, type AgentQuery } from './engine'
import { agentProgramPath, withAgentProgram } from './agent-program'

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
  defineDesktopMain(({ handle, onStop, secrets, push, dataDirectory }) => {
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

    const engine = createChatEngine({
      query,
      dataDirectory,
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

    // A turn's agent runs as a child process: end every turn with the app.
    onStop(() => engine.stopAll())
  })

// Each turn starts the SDK's program from where the app has it (`agent-program.ts`): the SDK's
// own lookup fails once it is bundled into the app.
export default createAiChatMain({ query: withAgentProgram(query, () => agentProgramPath()) })
