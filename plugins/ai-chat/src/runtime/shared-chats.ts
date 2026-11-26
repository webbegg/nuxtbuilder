// The renderer's one chat hub (`../chat-hub.ts`), shared by the chat page and the assistant
// panel: a reply streaming in the panel shows on the page when the user expands it, and back.
import { CHAT_CHANNELS, type ChatPush } from '../chat'
import { createChatHub, type ChatHub } from '../chat-hub'
import type { Turn } from '../conversation'

let hub: ChatHub | undefined

/**
 * The shared hub; `wrap` (Vue's `reactive`) applies to the chats it opens. A view calls
 * `retain()` once mounted and the function it returns once unmounted.
 */
export function sharedChats(wrap: (turns: Turn[]) => Turn[]): ChatHub {
  hub ??= createChatHub({
    wrap,
    subscribe: listener =>
      window.desktop?.onPush(CHAT_CHANNELS.event, data => listener(data as ChatPush))
  })
  return hub
}
