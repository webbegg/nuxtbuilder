// The @ mention channels of the main module: they search a linked chat's folder and describe
// the files dropped into its prompt. The folder is always the one saved with the chat: the page
// only names the chat, so it cannot point either channel at another folder.
import type { DesktopMainContext } from '@nuxtbuilder/kit/main'
import { describeDropped } from './dropped'
import { createEntriesSearch } from './entries'
import type { ChatLink } from './linking'
import { workingFolderOf } from './workspace'
import {
  describeDroppedProblem,
  MENTION_CHANNELS,
  searchEntriesProblem,
  type DescribeDroppedRequest,
  type SearchEntriesRequest
} from './mentions'

export interface MentionChannelsOptions {
  handle: DesktopMainContext['handle']
  /** Where the chats' links are saved (the chat history). */
  links: { linkOf(chatId: string): Promise<ChatLink | undefined> }
}

/** Handles `MENTION_CHANNELS`. */
export function registerMentionChannels({ handle, links }: MentionChannelsOptions): void {
  const entries = createEntriesSearch()

  /** The link of `chatId`, or an error saying `action` is refused. */
  const linkOf = async (chatId: string, action: string): Promise<ChatLink> => {
    const link = await links.linkOf(chatId)
    if (!link) throw new Error(`Plugin "ai-chat" cannot ${action}: Link a folder to the chat first.`)
    return link
  }

  handle(MENTION_CHANNELS.search, async (_event, request) => {
    const action = 'search the files'
    const problem = searchEntriesProblem(request)
    if (problem !== undefined) throw new Error(`Plugin "ai-chat" cannot ${action}: ${problem}`)
    const { chatId, query } = request as SearchEntriesRequest
    // The files the chat works on: its worktree's, if it has one.
    return entries.search(workingFolderOf(await linkOf(chatId, action)), query)
  })

  handle(MENTION_CHANNELS.describeDropped, async (_event, request) => {
    const action = 'add the dropped files'
    const problem = describeDroppedProblem(request)
    if (problem !== undefined) throw new Error(`Plugin "ai-chat" cannot ${action}: ${problem}`)
    const { chatId, paths } = request as DescribeDroppedRequest
    // Files are dropped from the linked folder; their relative paths name the same files in a
    // worktree of the chat's.
    return describeDropped(paths, (await linkOf(chatId, action)).folder)
  })
}
