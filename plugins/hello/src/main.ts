import { defineDesktopMain } from '@nuxtbuilder/kit/main'

// Runs in the Electron main process, so it may use Node and Electron APIs. Keep it free
// of `nuxt` imports. `handle` and `push` only accept channels declared in `main.channels`
// (see module.ts); the handler runs only for pages served by the app itself, and a push
// reaches only this plugin's pages (`/hello` and below).
export default defineDesktopMain(({ handle, push }) => {
  let greetings = 0
  handle('plugin:hello:greet', (_event, name) => {
    // Arguments come from the renderer: validate them, never trust their type.
    const who = typeof name === 'string' && name.trim() !== '' ? name.trim() : 'world'
    // Pushed to the plugin's open pages, which listen through `window.desktop.onPush`.
    push('plugin:hello:greeted', { count: ++greetings })
    return `Hello, ${who}! This greeting came from the Electron main process.`
  })
})
