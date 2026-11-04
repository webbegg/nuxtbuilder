// The chats the page has open: one conversation per chat id, so the events of two chats
// running at once never mix. Pure: no Vue, Nuxt or Electron imports.
import type { ChatPush } from './chat'
import { createConversation, type Conversation, type Turn } from './conversation'

export interface OpenChats {
  /**
   * The conversation of `chatId`, opened with `turns` (none unless given) when it is not open
   * yet. An open chat stays as it is, so a running turn keeps its streamed parts.
   */
  open(chatId: string, turns?: Turn[]): Conversation
  /** Whether `chatId` is open. */
  isOpen(chatId: string): boolean
  /** Applies a pushed event to its chat's conversation; ignored when that chat is not open. */
  apply(push: ChatPush): void
  /** Forgets `chatId`, such as once it is deleted. */
  close(chatId: string): void
}

/**
 * Open chats whose turn arrays go through `wrap` first: the page passes Vue's `reactive`, so
 * it reacts to their changes.
 */
export function createOpenChats(wrap: (turns: Turn[]) => Turn[] = (turns) => turns): OpenChats {
  const conversations = new Map<string, Conversation>()

  return {
    open(chatId, turns = []) {
      let conversation = conversations.get(chatId)
      if (!conversation) {
        conversation = createConversation(wrap([...turns]))
        conversations.set(chatId, conversation)
      }
      return conversation
    },
    isOpen: (chatId) => conversations.has(chatId),
    apply: ({ chatId, event }) => conversations.get(chatId)?.apply(event),
    close: (chatId) => void conversations.delete(chatId)
  }
}
