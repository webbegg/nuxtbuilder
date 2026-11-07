import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'

// The Google OAuth client, read the way electron-vite reads main-process variables:
// `MAIN_VITE_*` from the environment and from `.env`, `.env.local`, `.env.[mode]` and
// `.env.[mode].local` (see .env.example). Read when the app is built, never at runtime.
const env = loadEnv(
  process.env.NODE_ENV === 'production' ? 'production' : 'development',
  fileURLToPath(new URL('.', import.meta.url)),
  'MAIN_VITE_'
)

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  // The app shell, appearance, window chrome, SPA mode and the Electron Nitro
  // preset (NUXT_DESKTOP=1) come from the core layer.
  extends: ['@nuxtbuilder/core'],

  modules: [
    // Add each feature plugin here and as a devDependency in package.json; its pages,
    // components, API routes and Electron handlers come with it.
    // See docs/writing-a-plugin.md at the repository root.
    '@nuxt/eslint',
    // Meeting alerts: an always-on-top window one minute before a meeting starts.
    '@nuxtbuilder/plugin-google-calendar',
    // Home's Jira tickets: an API token in Settings → General, or the Atlassian CLI.
    '@nuxtbuilder/plugin-jira',
    // Home's GitHub pull requests: from the GitHub CLI (`gh auth login`).
    '@nuxtbuilder/plugin-github',
    // Home's plan: Jira tickets and pull requests dragged onto the free time of the hour grid.
    '@nuxtbuilder/plugin-planner',
    // Claude through the user's own Anthropic API key (Settings → General) or Claude Code login:
    // the assistant asks it for the briefing. Its agent program is packaged by the plugin's hook.
    '@nuxtbuilder/plugin-ai-chat',
    // Home's day assistant: a briefing of the day, the unread inbox and a plan for the planner.
    '@nuxtbuilder/plugin-assistant'
  ],

  devtools: {
    enabled: true
  },

  app: {
    head: {
      title: 'Indaface',
      link: [
        { rel: 'icon', href: '/favicon.ico' }
      ]
    }
  },

  compatibilityDate: '2026-06-30',

  // Only the sign-in for the day assistant: indaface has no chat page.
  aiChat: {
    page: false
  },

  // Read by the Electron host at build time (see the root README).
  desktop: {
    // A tray app: no window at start, no Dock icon, keeps running when its window closes.
    backgroundMode: true,
    tray: {
      // Relative to this app; the base packaging config ships it with its @2x variant. The
      // `Template` suffix and the @2x variant are macOS template image conventions.
      icon: 'build/trayTemplate.png',
      tooltip: 'Indaface'
    },
    // Applied on first run only; afterwards the user's choice in Settings → General wins.
    openAtLogin: { default: true }
  },

  // The plugin's options reach its main process only, never the page code, so the client
  // secret stays out of the renderer. Without a client id, sign-in shows as not configured.
  googleCalendar: {
    clientId: env.MAIN_VITE_GOOGLE_CLIENT_ID,
    clientSecret: env.MAIN_VITE_GOOGLE_CLIENT_SECRET
  }
})
