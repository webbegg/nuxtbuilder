// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  // The app shell, appearance, window chrome, SPA mode and the Electron Nitro
  // preset (NUXT_DESKTOP=1) come from the core layer.
  extends: ['@nuxtbuilder/core'],

  modules: [
    '@nuxt/eslint'
  ],

  devtools: {
    enabled: true
  },

  app: {
    head: {
      title: 'Nuxt Desktop',
      link: [
        { rel: 'icon', href: '/favicon.ico' }
      ]
    }
  },

  compatibilityDate: '2026-06-30',

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
