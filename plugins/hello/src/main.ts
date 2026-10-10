import { defineDesktopMain } from '@nuxtbuilder/kit/main'

// Runs in the Electron main process, so it may use Node and Electron APIs. Keep it free
// of `nuxt` imports. `handle` only accepts channels declared in `main.channels`
// (see module.ts) and runs the handler only for pages served by the app itself.
export default defineDesktopMain(({ handle }) => {
  handle('plugin:hello:greet', (_event, name) => {
    // Arguments come from the renderer: validate them, never trust their type.
    const who = typeof name === 'string' && name.trim() !== '' ? name.trim() : 'world'
    return `Hello, ${who}! This greeting came from the Electron main process.`
  })
})
