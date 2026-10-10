import { fileURLToPath } from 'node:url'
import { defineDesktopConfig } from '@nuxtbuilder/electron/vite'

// The window loads the Nuxt app (apps/quickstart), so there is no renderer build. The
// quickstart owns this config from T5 on; until then it points at the quickstart.
export default defineDesktopConfig({
  appRoot: fileURLToPath(new URL('../../apps/quickstart', import.meta.url))
})
