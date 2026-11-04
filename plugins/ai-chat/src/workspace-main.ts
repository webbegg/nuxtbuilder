// The main module's side of a linked chat's git workspace (see `workspace.ts`): its branches
// and its branch mode. Every name the page sends is checked here before git sees it, and git
// runs with its arguments as a list, never through a shell.
import type { DesktopMainContext } from '@nuxtbuilder/kit/main'
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { isChatId } from './chat'
import type { ChatHistory } from './chat-history'
import type { ChatLink } from './linking'
import { createBranch, listBranches, switchBranch } from './branches'
import { worktreesFolder } from './paths'
import {
  WORKSPACE_CHANNELS,
  branchNameProblem,
  isBranchMode,
  workingFolderOf,
  type BranchList,
  type ChatWorktree
} from './workspace'
import { createWorktree, removeWorktree, removeWorktreesExcept } from './worktrees'

export interface WorkspaceChannelsDependencies {
  handle: DesktopMainContext['handle']
  /** The plugin's data directory: the chats' worktrees go in its `worktrees` folder. */
  dataDirectory: string
  /** Where each chat's link (with its worktree) and session are saved. */
  history: Pick<ChatHistory, 'linkOf' | 'link' | 'sessionOf' | 'unsavedLinks' | 'savedWorktreePaths'>
  /** Whether a turn of a chat is running: the branch waits for it. */
  isRunning: (chatId: string) => boolean
}

/**
 * Handles the `WORKSPACE_CHANNELS`. Answers what the other channels need of a chat's worktree:
 * whether its chat may link another folder, and removing it with its chat.
 */
export function registerWorkspaceChannels({
  handle,
  dataDirectory,
  history,
  isRunning
}: WorkspaceChannelsDependencies) {
  // One change at a time: two quick picks must not create two worktrees for one chat.
  let queue: Promise<unknown> = Promise.resolve()
  const serialized = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task)
    queue = run.catch(() => undefined)
    return run
  }

  /** Runs `task`; its error says that `action` was refused. */
  const refusing = async <T>(action: string, task: () => Promise<T>): Promise<T> => {
    try {
      return await task()
    } catch (error) {
      throw new Error(`Plugin "ai-chat" cannot ${action}: ${errorMessage(error)}`, { cause: error })
    }
  }

  /** The chat id of a request, checked. */
  const chatIdOf = (chatId: unknown): string => {
    if (!isChatId(chatId)) throw new Error('the chat id is invalid.')
    return chatId
  }

  /** The link of `chatId`, which must be linked. */
  const linkedOf = async (chatId: string): Promise<ChatLink> => {
    const link = await history.linkOf(chatId)
    if (!link) throw new Error('Link a folder to the chat first.')
    return link
  }

  /** Runs `change` on the folder `chatId` works in once no reply runs, and lists its branches again. */
  const changeBranch = (chatId: string, change: (folder: string) => Promise<void>) =>
    serialized(async (): Promise<BranchList> => {
      const folder = workingFolderOf(await linkedOf(chatId))
      // A branch change rewrites the files the running reply works on.
      if (isRunning(chatId)) throw new Error('Wait for the reply to finish.')
      await change(folder)
      const branches = await listBranches(folder)
      if (!branches) throw new Error('The folder is no longer a git repository.')
      return branches
    })

  const requestOf = (request: unknown) => (request ?? {}) as Partial<Record<string, unknown>>

  handle(WORKSPACE_CHANNELS.branches, (_event, chatId) =>
    refusing('list the branches', async () => {
      const link = await history.linkOf(chatIdOf(chatId))
      return link ? listBranches(workingFolderOf(link)) : null
    })
  )

  handle(WORKSPACE_CHANNELS.switchBranch, (_event, request) =>
    refusing('switch the branch', async () => {
      const { chatId, name } = requestOf(request)
      const id = chatIdOf(chatId)
      if (typeof name !== 'string') throw new Error('The branch name is missing.')
      return changeBranch(id, (folder) => switchBranch(folder, name))
    })
  )

  handle(WORKSPACE_CHANNELS.createBranch, (_event, request) =>
    refusing('create the branch', async () => {
      const { chatId, name } = requestOf(request)
      const id = chatIdOf(chatId)
      const problem = branchNameProblem(name)
      if (problem !== undefined) throw new Error(problem)
      return changeBranch(id, (folder) => createBranch(folder, name as string))
    })
  )

  handle(WORKSPACE_CHANNELS.setMode, (_event, request) =>
    refusing('change the branch mode', async () => {
      const { chatId, mode, base } = requestOf(request)
      const id = chatIdOf(chatId)
      if (!isBranchMode(mode)) throw new Error('the branch mode is unknown.')
      if (base !== undefined && typeof base !== 'string') throw new Error('The base branch is missing.')
      return serialized(async () => {
        const link = await linkedOf(id)
        // The agent's session holds the folder it ran in.
        if (isRunning(id) || (await history.sessionOf(id)) !== undefined) {
          throw new Error('Start a new chat to change the branch mode.')
        }
        let worktree: ChatWorktree | undefined
        if (mode === 'worktree') {
          const from = base ?? (await listBranches(link.folder))?.current
          if (from === undefined) throw new Error('A worktree needs a git repository.')
          if (from === null) throw new Error('Pick the branch the worktree starts from.')
          worktree = await createWorktree(link.folder, from, worktreesFolder(dataDirectory))
        }
        if (link.worktree) await removeWorktree(link.folder, link.worktree)
        const next: ChatLink = { folder: link.folder, access: link.access }
        if (worktree) next.worktree = worktree
        await history.link(id, next)
        return next
      })
    })
  )

  return {
    /** Throws when `chatId` works in its own worktree: its folder can't change then. */
    async checkRelink(chatId: string): Promise<void> {
      if ((await history.linkOf(chatId))?.worktree) {
        throw new Error(
          'The chat works in its own worktree: switch it back to the current checkout, or start a new chat, to link another folder.'
        )
      }
    },

    /**
     * Links `link` to `chatId` once no branch mode change runs, if `stillWanted` accepts the
     * chat's link then; resolves with whether it was linked.
     */
    linkPicked: (
      chatId: string,
      link: ChatLink,
      stillWanted: (current: ChatLink | undefined) => boolean
    ): Promise<boolean> =>
      serialized(async () => {
        if (!stillWanted(await history.linkOf(chatId))) return false
        await history.link(chatId, link)
        return true
      }),

    /**
     * Removes the worktree the plugin created for `chatId`, if any, with the changes not
     * committed in it; its branch stays when something was committed to it.
     */
    removeWorktreeOf: (chatId: string) =>
      serialized(async () => {
        const link = await history.linkOf(chatId)
        if (link?.worktree) await removeWorktree(link.folder, link.worktree)
      }),

    /** Removes the worktrees of the chats never sent, as when the app stops: none is saved. */
    removeUnsentWorktrees: () =>
      serialized(async () => {
        for (const link of history.unsavedLinks().values()) {
          if (link.worktree) await removeWorktree(link.folder, link.worktree)
        }
      }),

    /**
     * Removes the worktrees the plugin created that no saved chat works in, as those of chats
     * never sent when the app did not stop cleanly.
     */
    removeUnusedWorktrees: () =>
      serialized(async () =>
        removeWorktreesExcept(worktreesFolder(dataDirectory), await history.savedWorktreePaths())
      )
  }
}
