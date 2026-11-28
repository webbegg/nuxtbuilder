// https://nuxt.com/docs/api/configuration/nuxt-config
import { NOTE_CHANNELS } from './desktop/channels'

export default defineNuxtConfig({
  // The app shell, appearance, window chrome, SPA mode and the Electron Nitro preset come from
  // the core layer.
  extends: ['@nuxtbuilder/core'],

  modules: [
    '@nuxt/eslint',
    // Claude in the assistant panel beside every page, and the chat page. As the panel's plugin
    // it gets every plugin's actions (kit ADR 0009) and offers them as tools to a chat with no folder.
    '@nuxtbuilder/plugin-ai-chat',
    // A task list the user and the assistant both work on: pages, view context, a command, and
    // the actions list, add, complete and remove.
    '@nuxtbuilder/plugin-tasks',
    // Third-party apps through Composio, with the user's own key (kit ADR 0014): Settings →
    // Integrations, and the actions search-tools, read and run.
    '@nuxtbuilder/plugin-composio'
  ],

  devtools: {
    enabled: true
  },

  app: {
    head: {
      title: 'Agentic App',
      link: [
        { rel: 'icon', href: '/favicon.ico' }
      ]
    }
  },

  compatibilityDate: '2026-06-30',

  // The app's own actions, without a plugin (kit ADR 0013): `desktop/main.ts` runs in the main
  // process as "app" and adds a note the assistant reads and, with the user's approval, writes.
  // Home shows the note, through its channels.
  desktop: {
    main: { entry: './desktop/main.ts', channels: Object.values(NOTE_CHANNELS) }
  }
})
