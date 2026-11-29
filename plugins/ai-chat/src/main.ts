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
import { ASK_CHANNELS, askRequestProblem, type AskRequest } from './ask'
import { createChatEngine, type AgentQuery } from './engine'
import { HISTORY_CHANNELS } from './history'
import { agentProgramPath, withAgentProgram } from './agent-program'
import { createModelCatalog } from './model-catalog'
import {
  DEFAULT_MODEL_OPTIONS,
  MODEL_CHANNELS,
  modelOptions,
  modelSettingsProblem,
  normalizeSettings,
  type ModelSettings
} from './models'
import { DEFAULT_ACCESS_MODE } from './access'
import {
  APPROVAL_CHANNELS,
  approvalDecisionProblem,
  questionAnswerProblem,
  type ApprovalDecision,
  type QuestionAnswer
} from './approval'
import { LINK_CHANNELS, accessRequestProblem, type AccessRequest, type ChatLink } from './linking'
import { createPendingApprovals } from './pending-approvals'
import { registerWorkspaceChannels } from './workspace-main'
import { workingFolderOf } from './workspace'
import { registerMentionChannels } from './mention-channels'
import { CHANGES_CHANNELS, createTurnSnapshots, diffRequestProblem, type DiffRequest } from './changes'
import { fileDiff } from './checkpoint'
import { appToolSet } from './app-tools'
import { commandActions, openActions, uiAction } from './app-actions'
import { REMOTE_SERVER_CHANNELS, remoteServerSaveProblem, type RemoteServerSave } from './remote-servers'
import { createRemoteServerStore } from './remote-server-store'

export type { AgentQuery } from './engine'

/** The `secrets` key the user's Anthropic API key is stored under. */
const API_KEY_SECRET = 'anthropic-api-key'

/** The `storage` key the user's model and effort pick is saved under. */
const MODEL_SETTINGS_KEY = 'model-settings'

/** The error a channel throws when it refuses to `action` (such as "send the message"). */
const refusal = (action: string, reason: string) =>
  new Error(`Plugin "ai-chat" cannot ${action}: ${reason}`)

/**
 * `value` as a `T`, once its validator found no `problem`; otherwise the error refusing to
 * `action`. Every argument from the renderer goes through a validator before it is used.
 */
function accepted<T>(value: unknown, problem: string | undefined, action: string): T {
  if (problem !== undefined) throw refusal(action, problem)
  return value as T
}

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
  defineDesktopMain(({ handle, onStart, onStop, secrets, storage, push, dataDirectory, pickFolder, badge, addAction, assistant }) => {
    const readApiKey = () => secrets.get(API_KEY_SECRET)
    // The models the key can use: listed again once the key changes.
    const models = createModelCatalog({ query, dataDirectory, readApiKey })

    const status = async (): Promise<ApiKeyStatus> => ({
      set: (await secrets.get(API_KEY_SECRET)) !== undefined
    })

    handle(API_KEY_CHANNELS.status, () => status())

    handle(API_KEY_CHANNELS.set, async (_event, key) => {
      // The key comes from the renderer: check it, and never echo it in an error.
      const checked = accepted<string>(key, apiKeyProblem(key), 'store the API key')
      await secrets.set(API_KEY_SECRET, checked.trim())
      models.forget()
      return status()
    })

    handle(API_KEY_CHANNELS.remove, async () => {
      await secrets.delete(API_KEY_SECRET)
      models.forget()
      return status()
    })

    // The remote MCP servers of Settings → Claude (kit ADR 0014). Their header values stay in the
    // secrets: every channel answers the list, which holds only the headers' names.
    const remoteServers = createRemoteServerStore({ storage, secrets })

    handle(REMOTE_SERVER_CHANNELS.list, () => remoteServers.list())

    handle(REMOTE_SERVER_CHANNELS.save, (_event, server) =>
      remoteServers.save(
        accepted<RemoteServerSave>(server, remoteServerSaveProblem(server), 'save the server')
      )
    )

    handle(REMOTE_SERVER_CHANNELS.remove, (_event, name) => {
      if (typeof name !== 'string') throw refusal('remove the server', 'The server name must be text.')
      return remoteServers.remove(name)
    })

    // Every chat is saved in the plugin's storage (see `chat-history.ts`).
    const history = createChatHistory({ storage, dataDirectory })

    // As the plugin that fills the assistant panel, it runs the app's actions in a chat with no
    // folder, and adds its own: showing a page or Settings (ADR 0009), listing and running the
    // page's commands (ADR 0010), and showing a card in the chat (ADR 0011).
    if (assistant) {
      for (const action of [...openActions(assistant), ...commandActions(assistant), uiAction()]) addAction(action)
    }

    // The approvals and questions the turns wait on, counted on the app icon:
    // a turn waits on the user there even while the window is in the background.
    const approvals = createPendingApprovals({ onCountChange: (count) => badge.set(count) })

    // The snapshots of each chat's turns: the diff channel reads no others.
    const turnSnapshots = createTurnSnapshots()

    const engine = createChatEngine({
      query,
      dataDirectory,
      sessions: history,
      links: history,
      approvals,
      readApiKey,
      ...(assistant && { appTools: (signal) => appToolSet(assistant, signal) }),
      remoteServers: () => remoteServers.connections(),
      emit: (chatId, event) => {
        if (event.type === 'files-changed') turnSnapshots.add(chatId, event.from, event.to)
        push(CHAT_CHANNELS.event, { chatId, event } satisfies ChatPush)
      }
    })

    handle(CHAT_CHANNELS.send, async (_event, request) => {
      const { chatId, prompt, images, settings, context, contextName } = accepted<SendRequest>(
        request,
        sendRequestProblem(request),
        'send the message'
      )
      const page = context === undefined ? undefined : { text: context, name: contextName }
      if (settings === undefined) {
        return engine.send(chatId, prompt, images, DEFAULT_MODEL_OPTIONS, page)
      }
      // Only a model and an effort the SDK listed reach it.
      const listed = await models.list()
      accepted(settings, modelSettingsProblem(listed, settings), 'send the message')
      return engine.send(chatId, prompt, images, modelOptions(listed, settings), page)
    })

    // One-off answers for other plugins' pages (see `ask.ts`): no tools, so the text it is
    // given (messages from other services, say) can make Claude say things, never do them.
    // Like a send with no pick, it runs on the default pick unchecked: listing the models first
    // would start one more agent process before the answer.
    handle(ASK_CHANNELS.ask, (_event, request) =>
      engine.ask(
        accepted<AskRequest>(request, askRequestProblem(request), 'answer'),
        DEFAULT_MODEL_OPTIONS
      )
    )

    /** `chatId`, checked to be a chat id, or an error saying `action` is refused. */
    const checkedChatId = (chatId: unknown, action: string): string =>
      accepted<string>(chatId, isChatId(chatId) ? undefined : 'the chat id is invalid.', action)

    handle(CHAT_CHANNELS.stop, (_event, chatId) => {
      engine.stop(checkedChatId(chatId, 'stop the reply'))
    })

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
        throw refusal('link a folder', errorMessage(error))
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
      const { chatId, access } = accepted<AccessRequest>(
        request,
        accessRequestProblem(request),
        'set the access mode'
      )
      const linked = await history.linkOf(chatId)
      if (!linked) throw refusal('set the access mode', 'Link a folder to the chat first.')
      // The chat keeps its worktree, if any.
      const link: ChatLink = { ...linked, access }
      await history.link(chatId, link)
      return link
    })

    handle(APPROVAL_CHANNELS.approve, (_event, decision) => {
      const { chatId, requestId, allow } = accepted<ApprovalDecision>(
        decision,
        approvalDecisionProblem(decision),
        'settle the approval'
      )
      approvals.decide(chatId, requestId, allow)
    })

    handle(APPROVAL_CHANNELS.answer, (_event, answer) => {
      const { chatId, requestId, replies } = accepted<QuestionAnswer>(
        answer,
        questionAnswerProblem(answer),
        'answer the question'
      )
      approvals.answer(chatId, requestId, replies)
    })

    // The @ menu and the files dropped into a linked chat's prompt, from its folder only.
    registerMentionChannels({ handle, links: history })

    // The diff of a file a turn changed, read in the folder the chat works in (its worktree's, if any).
    handle(CHANGES_CHANNELS.diff, async (_event, request) => {
      const { chatId, from, to, path } = accepted<DiffRequest>(
        request,
        diffRequestProblem(request),
        'show the diff'
      )
      const linked = await history.linkOf(chatId)
      if (!linked) return ''
      if (!turnSnapshots.has(chatId, from, to)) {
        throw refusal('show the diff', 'The snapshots are not a turn of this chat.')
      }
      return fileDiff(workingFolderOf(linked), from, to, path)
    })

    handle(MODEL_CHANNELS.list, () => models.list())

    handle(MODEL_CHANNELS.settings, async () =>
      normalizeSettings(await models.list(), await storage.get(MODEL_SETTINGS_KEY))
    )

    handle(MODEL_CHANNELS.setSettings, async (_event, settings) => {
      const { model, effort } = accepted<ModelSettings>(
        settings,
        modelSettingsProblem(await models.list(), settings),
        'save the model'
      )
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
