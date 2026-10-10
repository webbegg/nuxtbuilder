import { defineConfig } from 'electron-vite'

// The window loads the Nuxt app (nuxt-app), so there is no renderer build.
export default defineConfig({
  main: {},
  preload: {}
})
