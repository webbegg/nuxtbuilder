import { fileURLToPath } from 'node:url'
import { defineDesktopConfig } from '@nuxtbuilder/electron/vite'

// There is no renderer build: the window loads this Nuxt app. Main and preload are the
// @nuxtbuilder/electron sources; the plugin manifest comes from `.nuxt/desktop`
// (written by `nuxt prepare`, `nuxt dev` and `nuxt build`). Both are emitted as
// `out/<process>/index.cjs`, which `main` in package.json points at.
export default defineDesktopConfig({
  appRoot: fileURLToPath(new URL('.', import.meta.url))
})
