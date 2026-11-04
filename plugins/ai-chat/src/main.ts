import { query } from '@anthropic-ai/claude-agent-sdk'
import { defineDesktopMain, errorMessage, type DesktopMainRegister } from '@nuxtbuilder/kit/main'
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
import { agentProgramPath, withAgentProgram } from './agent-program'
import { createModelCatalog } from './model-catalog'
import {
  MODEL_CHANNELS,
  modelOptions,
  modelSettingsProblem,
  normalizeSettings,
  type ModelSettings
} from './models'
import { DEFAULT_ACCESS_MODE, isAccessMode } from './access'
import {
  APPROVAL_CHANNELS,
  approvalDecisionProblem,
  questionAnswerProblem,
  type ApprovalDecision,
  type QuestionAnswer
} from './approval'
import { LINK_CHANNELS, type ChatLink } from './linking'
import { createPendingApprovals } from './pending-approvals'
import { registerWorkspaceChannels } from './workspace-main'
import { workingFolderOf } from './workspace'
import { handleMentionChannels } from './mention-channels'
import { CHANGES_CHANNELS, createTurnSnapshots, diffRequestProblem, type DiffRequest } from './changes'
import { fileDiff } from './checkpoint'

export type { AgentQuery } from './engine'

/** The `secrets` key the user's Anthropic API key is stored under. */
const API_KEY_SECRET = 'anthropic-api-key'

/** The `storage` key the user's model and effort pick is saved under. */
const MODEL_SETTINGS_KEY = 'model-settings'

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
  defineDesktopMain(({ handle, onStart, onStop, secrets, storage, push, dataDirectory, pickFolder }) => {
    const readApiKey = () => secrets.get(API_KEY_SECRET)
    // The models the key can use: listed again once the key changes.
    const models = createModelCatalog({ query, dataDirectory, readApiKey })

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
      models.forget()
      return status()
    })

    handle(API_KEY_CHANNELS.remove, async () => {
      await secrets.delete(API_KEY_SECRET)
      models.forget()
      return status()
    })

    // Every chat is saved in the plugin's storage (see `chat-history.ts`).
    const history = createChatHistory({ storage, dataDirectory })

    // The approvals and questions the turns of linked chats wait on.
    const approvals = createPendingApprovals()

    // The snapshots of each chat's turns: the diff channel reads no others.
    const turnSnapshots = createTurnSnapshots()

    const engine = createChatEngine({
      query,
      dataDirectory,
      sessions: history,
      links: history,
      approvals,
      readApiKey,
      emit: (chatId, event) => {
        if (event.type === 'files-changed') turnSnapshots.add(chatId, event.from, event.to)
        push(CHAT_CHANNELS.event, { chatId, event } satisfies ChatPush)
      }
    })

    handle(CHAT_CHANNELS.send, async (_event, request) => {
      const problem = sendRequestProblem(request)
      if (problem !== undefined) {
        throw new Error(`Plugin "ai-chat" cannot send the message: ${problem}`)
      }
      const { chatId, prompt, images, settings } = request as SendRequest
      if (settings === undefined) return engine.send(chatId, prompt, images)
      // Only a model and an effort the SDK listed reach it.
      const listed = await models.list()
      const settingsProblem = modelSettingsProblem(listed, settings)
      if (settingsProblem !== undefined) {
        throw new Error(`Plugin "ai-chat" cannot send the message: ${settingsProblem}`)
      }
      return engine.send(chatId, prompt, images, modelOptions(listed, settings))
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

    // The chats deleted while the app runs: a folder picked for one of them is dropped.
    const deletedChats = new Set<string>()

    // The branches of a linked chat's folder, and its own worktree (see `workspace-main.ts`).
    const workspace = registerWorkspaceChannels({
      handle,
      dataDirectory,
      history,
      isRunning: (chatId) => engine.isRunning(chatId)
    })

    handle(HISTORY_CHANNELS.delete, async (_event, chatId) => {
      const id = checkedChatId(chatId, 'delete the chat')
      // A running turn would keep writing the chat's transcript.
      await engine.end(id)
      deletedChats.add(id)
      await workspace.removeWorktreeOf(id)
      await history.remove(id)
      turnSnapshots.forget(id)
    })

    // A folder is linked only from the folder picker: the page never names a folder.
    handle(LINK_CHANNELS.link, async (_event, chatId) => {
      const id = checkedChatId(chatId, 'link a folder')
      await workspace.checkRelink(id).catch((error: unknown) => {
        throw new Error(`Plugin "ai-chat" cannot link a folder: ${errorMessage(error)}`)
      })
      const before = await history.linkOf(id)
      const folder = await pickFolder({ title: 'Link a folder' })
      if (folder === undefined) return null
      const link: ChatLink = { folder, access: before?.access ?? DEFAULT_ACCESS_MODE }
      // The picker is open a while: a folder picked after the chat was deleted, or after it
      // moved to (or out of) a worktree, is dropped, as linking would orphan that worktree.
      const linked = await workspace.linkPicked(id, link, (current) =>
        !deletedChats.has(id) && current?.worktree?.path === before?.worktree?.path
      )
      return linked ? link : null
    })

    handle(LINK_CHANNELS.setAccess, async (_event, request) => {
      const { chatId, access } = (request ?? {}) as Partial<Record<string, unknown>>
      const id = checkedChatId(chatId, 'set the access mode')
      if (!isAccessMode(access)) {
        throw new Error('Plugin "ai-chat" cannot set the access mode: the access mode is unknown.')
      }
      const linked = await history.linkOf(id)
      if (!linked) {
        throw new Error('Plugin "ai-chat" cannot set the access mode: Link a folder to the chat first.')
      }
      // The chat keeps its worktree, if any.
      const link: ChatLink = { ...linked, access }
      await history.link(id, link)
      return link
    })

    handle(APPROVAL_CHANNELS.approve, (_event, decision) => {
      const problem = approvalDecisionProblem(decision)
      if (problem !== undefined) {
        throw new Error(`Plugin "ai-chat" cannot settle the approval: ${problem}`)
      }
      const { chatId, requestId, allow } = decision as ApprovalDecision
      approvals.decide(chatId, requestId, allow)
    })

    handle(APPROVAL_CHANNELS.answer, (_event, answer) => {
      const problem = questionAnswerProblem(answer)
      if (problem !== undefined) {
        throw new Error(`Plugin "ai-chat" cannot answer the question: ${problem}`)
      }
      const { chatId, requestId, replies } = answer as QuestionAnswer
      approvals.answer(chatId, requestId, replies)
    })

    // The @ menu and the files dropped into a linked chat's prompt, from its folder only.
    handleMentionChannels({ handle, links: history })

    // The diff of a file a turn changed, read in the folder the chat works in (its worktree's, if any).
    handle(CHANGES_CHANNELS.diff, async (_event, request) => {
      const problem = diffRequestProblem(request)
      if (problem !== undefined) {
        throw new Error(`Plugin "ai-chat" cannot show the diff: ${problem}`)
      }
      const { chatId, from, to, path } = request as DiffRequest
      const linked = await history.linkOf(chatId)
      if (!linked) return ''
      if (!turnSnapshots.has(chatId, from, to)) {
        throw new Error('Plugin "ai-chat" cannot show the diff: The snapshots are not a turn of this chat.')
      }
      return fileDiff(workingFolderOf(linked), from, to, path)
    })

    handle(MODEL_CHANNELS.list, () => models.list())

    handle(MODEL_CHANNELS.settings, async () =>
      normalizeSettings(await models.list(), await storage.get(MODEL_SETTINGS_KEY))
    )

    handle(MODEL_CHANNELS.setSettings, async (_event, settings) => {
      const problem = modelSettingsProblem(await models.list(), settings)
      if (problem !== undefined) {
        throw new Error(`Plugin "ai-chat" cannot save the model: ${problem}`)
      }
      const { model, effort } = settings as ModelSettings
      await storage.set(MODEL_SETTINGS_KEY, { model, effort })
      return { model, effort } satisfies ModelSettings
    })

    // Left-over worktrees are cleaned up in the background: the app starts without waiting.
    onStart(() => {
      workspace.removeUnusedWorktrees().catch(() => {})
    })

    // A turn's agent runs as a child process: end every turn with the app. The worktrees of
    // chats never sent go with it, as nothing saved names them.
    onStop(async () => {
      engine.stopAll()
      await workspace.removeUnsentWorktrees()
    })
  })

// Each turn starts the SDK's program from where the app has it (`agent-program.ts`): the SDK's
// own lookup fails once it is bundled into the app.
export default createAiChatMain({ query: withAgentProgram(query, () => agentProgramPath()) })
