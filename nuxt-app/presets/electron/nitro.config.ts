import { fileURLToPath } from 'node:url'

// Nitro preset for the Electron desktop build. It behaves like `node-server`
// (same static serving and output layout) but swaps in an entry that exposes
// `start()` instead of listening on import.
export default {
  extends: 'node-server',
  entry: fileURLToPath(new URL('./entry.ts', import.meta.url))
}
