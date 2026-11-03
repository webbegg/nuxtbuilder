import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { API_KEY_CHANNELS } from './api-key'
import { CHAT_CHANNELS } from './chat'
import { HISTORY_CHANNELS } from './history'
import { MODEL_CHANNELS } from './models'
import { LINK_CHANNELS } from './linking'
import { APPROVAL_CHANNELS } from './approval'
import { WORKSPACE_CHANNELS } from './workspace'
import { MENTION_CHANNELS } from './mentions'
import { CHANGES_CHANNELS } from './changes'

// A Claude chat for the app that installs this plugin. It signs in with the user's own
// Anthropic API key, which Settings → General sets, replaces and removes. The key is kept
// in the plugin's encrypted secrets, in the main process only (see `main.ts`), which runs
// each turn through the Claude Agent SDK and pushes its events to the chat page.
export default defineDesktopPlugin({
  meta: {
    id: 'ai-chat',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: [
      API_KEY_CHANNELS.status,
      API_KEY_CHANNELS.set,
      API_KEY_CHANNELS.remove,
      CHAT_CHANNELS.send,
      CHAT_CHANNELS.stop,
      HISTORY_CHANNELS.list,
      HISTORY_CHANNELS.open,
      HISTORY_CHANNELS.delete,
      MODEL_CHANNELS.list,
      MODEL_CHANNELS.settings,
      MODEL_CHANNELS.setSettings,
      LINK_CHANNELS.link,
      LINK_CHANNELS.setAccess,
      APPROVAL_CHANNELS.approve,
      APPROVAL_CHANNELS.answer,
      MENTION_CHANNELS.search,
      MENTION_CHANNELS.describeDropped,
      WORKSPACE_CHANNELS.branches,
      WORKSPACE_CHANNELS.switchBranch,
      WORKSPACE_CHANNELS.createBranch,
      WORKSPACE_CHANNELS.setMode,
      CHANGES_CHANNELS.diff,
      // Pushed on (`ctx.push`), not handled.
      CHAT_CHANNELS.event
    ]
  },

  setup(_options, _nuxt, ctx) {
    // The chat page, /ai-chat. Without a key it asks for one and links to Settings.
    ctx.addPage('', './runtime/pages/chat.vue')

    // The API key in Settings → General: whether one is set, with Set, Replace and Remove.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})
