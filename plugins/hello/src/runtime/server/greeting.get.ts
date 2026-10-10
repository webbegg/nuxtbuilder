// Nitro handler behind GET /api/_hello/greeting (registered in module.ts). Nitro runs
// inside the Electron main process in the packaged app and as a dev server in `nuxt dev`,
// so keep handlers free of Electron APIs: reach the main process through IPC instead.
export default defineEventHandler(() => ({
  message: 'Hello from the Nitro server!'
}))
