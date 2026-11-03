import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { API_KEY_CHANNELS } from './api-key'

// A Claude chat for the app that installs this plugin. It signs in with the user's own
// Anthropic API key, which Settings → General sets, replaces and removes. The key is kept
// in the plugin's encrypted secrets, in the main process only (see `main.ts`).
export default defineDesktopPlugin({
  meta: {
    id: 'ai-chat',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: [API_KEY_CHANNELS.status, API_KEY_CHANNELS.set, API_KEY_CHANNELS.remove]
  },

  setup(_options, _nuxt, ctx) {
    // The chat page, /ai-chat. Without a key it asks for one and links to Settings.
    ctx.addPage('', './runtime/pages/chat.vue')

    // The API key in Settings → General: whether one is set, with Set, Replace and Remove.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})
