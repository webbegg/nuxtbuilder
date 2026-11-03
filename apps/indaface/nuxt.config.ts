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
    '@nuxtbuilder/plugin-google-calendar'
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

  // Read by the Electron host at build time (see the root README).
  desktop: {
    // A tray app: no window at start, no Dock icon, keeps running when its window closes.
    backgroundMode: true,
    tray: {
      // Relative to this app; packaged through `files` in electron-builder.yml. The
      // `Template` suffix and the @2x variant are macOS template image conventions.
      icon: 'build/trayTemplate.png',
      tooltip: 'Indaface'
    },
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
