import { defineNuxtConfig } from 'nuxt/config'
import { fileURLToPath } from 'node:url'
import { desktopNitroConfig } from './config/nitro'

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/ui',
    fromHere('./modules/desktop/index.ts')
  ],

  // SPA: Nitro serves the shell and the client renders every route, including not-found.
  ssr: false,

  css: [fromHere('./app/assets/css/main.css')],

  compatibilityDate: '2026-06-30',

  nitro: desktopNitroConfig(process.env)
})
