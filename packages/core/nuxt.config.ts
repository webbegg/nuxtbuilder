import { defineNuxtConfig } from 'nuxt/config'
import { fileURLToPath } from 'node:url'
import { desktopNitroConfig } from './config/nitro'
import { stylistic } from './config/stylistic.mjs'

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// Every family a theme preset (app/utils/theme) can set. Themes switch fonts at runtime, so
// no CSS names most of them statically: `global` makes @nuxt/fonts emit their faces anyway.
const THEME_FONT_FAMILIES = [
  'Public Sans',
  'Geist',
  'Geist Mono',
  'Roboto',
  'Figtree',
  'Nunito',
  'Manrope',
  'Inter',
  'Plus Jakarta Sans',
  'Bricolage Grotesque',
  'Outfit',
  'Poppins',
  'DM Sans',
  'Source Serif 4'
]

// Options for @nuxt/fonts and @nuxt/icon, which @nuxt/ui installs. Spread into the config rather
// than written inline: an app type-checks this file against its own copy of Nuxt's schema, which
// only its own `.nuxt` augments, so inline module keys fail there as unknown properties.
const offlineAssets = {
  // The packaged app allows `font-src 'self' data:` only. The google provider is resolved at
  // build time: the files are downloaded into the build and served from `/_fonts/` (in dev,
  // proxied through the same path), so the browser never contacts Google.
  fonts: {
    families: THEME_FONT_FAMILIES.map(name => ({
      name,
      provider: 'google',
      global: true,
      weights: [400, 500, 600, 700, 800],
      styles: ['normal' as const]
    }))
  },

  // The packaged app allows `connect-src 'self'` only, so icons come from the client bundle and
  // nothing is fetched at runtime: no Iconify API, no server bundle. The scan globs are relative to
  // each layer's root, so they cover this layer and every app extending it; `ts` is added for the
  // icon names in utils (settings sections, theme icon sets).
  icon: {
    provider: 'none' as const,
    fallbackToApi: false,
    serverBundle: false as const,
    clientBundle: {
      scan: {
        globInclude: ['**/*.{vue,jsx,tsx,md,mdc,mdx,yml,yaml,ts}']
      }
    }
  }
}

// The default ESLint stylistic options for an app that installs @nuxt/eslint. Spread in for the same
// reason as `offlineAssets`: the layer does not install @nuxt/eslint, so its schema has no `eslint` key.
const lintDefaults = {
  eslint: {
    config: { stylistic: { ...stylistic } }
  }
}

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

  nitro: desktopNitroConfig(process.env),

  ...offlineAssets,

  ...lintDefaults
})
