import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { COMPOSIO_CHANNELS } from './composio'

// Third-party connections through Composio, with the user's own key (kit ADR 0014): a
// Settings → Integrations card for the key, the connected apps and the read-only tools, and the
// actions search-tools, read and run for the assistant. Pages reach the same search and read
// through the channels in `composio.ts`.
export default defineDesktopPlugin({
  meta: {
    id: 'composio',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: Object.values(COMPOSIO_CHANNELS)
  },

  setup(_options, _nuxt, ctx) {
    ctx.addSettingsSection('integrations', './runtime/settings/IntegrationsSection.vue')
  }
})
