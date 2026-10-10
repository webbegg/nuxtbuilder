// Builds apps/quickstart with the `electron` Nitro preset (NUXT_DESKTOP=1).
// A script keeps this cross-platform: `VAR=1 cmd` is POSIX-only.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const nuxtApp = fileURLToPath(new URL('../../../apps/quickstart', import.meta.url))
const result = spawnSync('pnpm', ['--dir', nuxtApp, 'build'], {
  stdio: 'inherit',
  // pnpm is a .cmd shim on Windows, which needs a shell to be resolved.
  shell: process.platform === 'win32',
  env: { ...process.env, NUXT_DESKTOP: '1' }
})
process.exit(result.status ?? 1)
