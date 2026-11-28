import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { API_KEY_CHANNELS } from './api-key'
import { REMOTE_SERVER_CHANNELS } from './remote-servers'
import { CHAT_CHANNELS } from './chat'
import { ASK_CHANNELS } from './ask'
import { HISTORY_CHANNELS } from './history'
import { MODEL_CHANNELS } from './models'
import { LINK_CHANNELS } from './linking'
import { APPROVAL_CHANNELS } from './approval'
import { WORKSPACE_CHANNELS } from './workspace'
import { MENTION_CHANNELS } from './mentions'
import { CHANGES_CHANNELS } from './changes'

export interface AiChatOptions {
  /**
   * Whether the app gets the chat page, /ai-chat (default `true`). With `false` the plugin only
   * signs in, with its Settings section, for other plugins' answers (`plugin:ai-chat:ask`).
   */
  page?: boolean
  /**
   * Whether the app gets Claude in its assistant panel, beside every page (default `true`): a
   * compact chat whose Expand opens it on the chat page. Turn it off when another plugin fills
   * the panel, since an app has one.
   */
  panel?: boolean
}

// A Claude chat for the app that installs this plugin. It signs in with the user's own
// Anthropic API key, which its Settings page (Settings → Claude) sets, replaces and removes. The key is kept
// in the plugin's encrypted secrets, in the main process only (see `main.ts`), which runs
// each turn through the Claude Agent SDK and pushes its events to the chat page.
export default defineDesktopPlugin<AiChatOptions>({
  meta: {
    id: 'ai-chat',
    url: import.meta.url
  },

  defaults: {
    page: true,
    panel: true
  },

  main: {
    entry: './main.ts',
    // Every channel the main module handles, plus `CHAT_CHANNELS.event`, which it pushes on.
    channels: [
      API_KEY_CHANNELS,
      CHAT_CHANNELS,
      ASK_CHANNELS,
      HISTORY_CHANNELS,
      MODEL_CHANNELS,
      LINK_CHANNELS,
      APPROVAL_CHANNELS,
      MENTION_CHANNELS,
      WORKSPACE_CHANNELS,
      CHANGES_CHANNELS,
      REMOTE_SERVER_CHANNELS
    ].flatMap((channels) => Object.values(channels))
  },

  setup(options, _nuxt, ctx) {
    // The chat page, /ai-chat. Without a key it asks for one and links to Settings.
    if (options.page !== false) {
      ctx.addPage('', './runtime/pages/chat.vue')
      // Its entry in the app's sidebar (when the app turns it on) and in the ⌘K palette.
      ctx.addNavItem({ label: 'Chat', icon: 'i-lucide-message-circle' })
    }

    // Claude beside every page, in the shell's assistant panel.
    if (options.panel !== false) {
      ctx.addAssistantPanel(
        { label: 'Claude', icon: 'i-lucide-sparkles' },
        './runtime/panel/AssistantPanel.vue'
      )
    }

    // Its own Settings page, Claude: whether an API key is set, with Set, Replace and Remove.
    ctx.addSettingsPage(
      { label: 'Claude', icon: 'i-lucide-message-circle' },
      './runtime/settings/SettingsPage.vue'
    )
  }
})
