// The desktop build (NUXT_DESKTOP=1, set by packages/electron `build:nuxt`) swaps the
// default node-server entry for one that exposes `start()`/`close()`.
// (`process` is read through globalThis because this app does not depend on @types/node.)
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
const desktop = env?.NUXT_DESKTOP === '1'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui'
  ],

  devtools: {
    enabled: true
  },

  css: ['~/assets/css/main.css'],

  routeRules: {
    '/': { prerender: true }
  },

  compatibilityDate: '2026-06-30',

  nitro: desktop ? { preset: './presets/electron' } : {},

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
