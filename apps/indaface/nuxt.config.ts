// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  // The app shell, appearance, window chrome, SPA mode and the Electron Nitro
  // preset (NUXT_DESKTOP=1) come from the core layer.
  extends: ['@nuxtbuilder/core'],

  modules: [
    // Add each feature plugin here and as a devDependency in package.json; its pages,
    // components, API routes and Electron handlers come with it.
    // See docs/writing-a-plugin.md at the repository root.
    '@nuxt/eslint'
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

  // How the Electron host runs the app; see packages/electron/README.md.
  desktop: {
    // Applied on first run only; afterwards the user's choice in Settings → General wins.
    openAtLogin: { default: true }
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
