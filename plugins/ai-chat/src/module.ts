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
    // Every channel the main module handles, plus `CHAT_CHANNELS.event`, which it pushes on.
    channels: [
      API_KEY_CHANNELS,
      CHAT_CHANNELS,
      HISTORY_CHANNELS,
      MODEL_CHANNELS,
      LINK_CHANNELS,
      APPROVAL_CHANNELS,
      MENTION_CHANNELS,
      WORKSPACE_CHANNELS,
      CHANGES_CHANNELS
    ].flatMap((channels) => Object.values(channels))
  },

  setup(_options, _nuxt, ctx) {
    // The chat page, /ai-chat. Without a key it asks for one and links to Settings.
    ctx.addPage('', './runtime/pages/chat.vue')

    // The API key in Settings → General: whether one is set, with Set, Replace and Remove.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})
