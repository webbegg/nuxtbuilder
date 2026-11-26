// The chats every view of the renderer shares: the chat page and the assistant panel show the
// same conversations, fed by one subscription to the push channel. Pure: no Vue, Nuxt or
// Electron imports.
import type { ChatPush } from './chat'
import type { Turn } from './conversation'
import { createOpenChats, type OpenChats } from './open-chats'

export interface ChatHub extends Pick<OpenChats, 'open' | 'isOpen' | 'close'> {
  /**
   * Starts using the hub from a view: the first one subscribes to the pushes. Returns the
   * function the view calls once it goes (twice is harmless). Throws when subscribing does, and
   * then counts nothing, so the next view tries again.
   */
  retain(): () => void
}

export interface ChatHubOptions {
  /**
   * Subscribes `listener` to every chat's pushes; returns the unsubscribe function, or
   * `undefined` without the desktop app.
   */
  subscribe: (listener: (push: ChatPush) => void) => (() => void) | undefined
  /** Applied to each opened chat's turns: the views pass Vue's `reactive`. */
  wrap?: (turns: Turn[]) => Turn[]
  /**
   * Called when a chat closes or the hub forgets them all: a view showing one of them looks
   * again (the chats are kept in a plain map, which Vue does not track).
   */
  changed?: () => void
}

/**
 * A hub of open chats shared by the views that retain it. Once the last one goes it
 * unsubscribes and forgets its chats: pushes may stop reaching this page then (only the plugin
 * that fills the assistant panel gets them on every page), and a chat kept would miss events.
 */
export function createChatHub({ subscribe, wrap, changed }: ChatHubOptions): ChatHub {
  let chats = createOpenChats(wrap)
  let users = 0
  let unsubscribe: (() => void) | undefined

  return {
    open: (chatId, turns) => chats.open(chatId, turns),
    isOpen: (chatId) => chats.isOpen(chatId),
    close(chatId) {
      chats.close(chatId)
      changed?.()
    },
    retain() {
      if (users === 0) unsubscribe = subscribe((push) => chats.apply(push))
      users++
      let released = false
      return () => {
        if (released) return
        released = true
        users--
        if (users > 0) return
        unsubscribe?.()
        unsubscribe = undefined
        chats = createOpenChats(wrap)
        changed?.()
      }
    }
  }
}

/**
 * What the chat page does to show a saved chat: read it from the history unless it is open and
 * the page knows its folder link (the open chats outlive the page, its links do not), and take
 * its turns only when it is not open, so a running turn keeps its streamed parts.
 */
export function openingSteps({ open, linkKnown }: { open: boolean; linkKnown: boolean }): {
  readSaved: boolean
  takeTurns: boolean
} {
  return { readSaved: !open || !linkKnown, takeTurns: !open }
}
