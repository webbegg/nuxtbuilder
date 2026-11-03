// The @ mention channels of the main module: they search a linked chat's folder and describe
// the files dropped into its prompt. The folder is always the one saved with the chat: the page
// only names the chat, so it cannot point either channel at another folder.
import type { DesktopMainContext } from '@nuxtbuilder/kit/main'
import { describeDropped } from './dropped'
import { createEntriesSearch } from './entries'
import type { ChatLink } from './linking'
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
export function handleMentionChannels({ handle, links }: MentionChannelsOptions): void {
  const entries = createEntriesSearch()

  /** The folder linked to `chatId`, or an error saying `action` is refused. */
  const linkedFolder = async (chatId: string, action: string): Promise<string> => {
    const link = await links.linkOf(chatId)
    if (!link) throw new Error(`Plugin "ai-chat" cannot ${action}: Link a folder to the chat first.`)
    return link.folder
  }

  handle(MENTION_CHANNELS.search, async (_event, request) => {
    const action = 'search the files'
    const problem = searchEntriesProblem(request)
    if (problem !== undefined) throw new Error(`Plugin "ai-chat" cannot ${action}: ${problem}`)
    const { chatId, query } = request as SearchEntriesRequest
    return entries.search(await linkedFolder(chatId, action), query)
  })

  handle(MENTION_CHANNELS.describeDropped, async (_event, request) => {
    const action = 'add the dropped files'
    const problem = describeDroppedProblem(request)
    if (problem !== undefined) throw new Error(`Plugin "ai-chat" cannot ${action}: ${problem}`)
    const { chatId, paths } = request as DescribeDroppedRequest
    return describeDropped(paths, await linkedFolder(chatId, action))
  })
}
