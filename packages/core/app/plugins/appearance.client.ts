import { applyAppearance, DEFAULT_APPEARANCE, themeStyleElement } from '../utils/appearance'
import {
  APPEARANCE_LOAD_TIMEOUT_MS,
  loadWithTimeout,
  safeStorage,
  selectPersistence
} from '../utils/appearance-persistence'

// Blocking (non-parallel) so Nuxt awaits it before mounting. The stored preferences are
// the single source of truth: `colorMode.preference` is always overwritten, and the
// `nuxt-color-mode` localStorage entry is never read.
export default defineNuxtPlugin(async () => {
  const desktop = window.desktop
  if (desktop?.platform) {
    document.documentElement.dataset.desktopPlatform = desktop.platform
  }

  const persistence = selectPersistence({ desktop, storage: safeStorage(() => window.localStorage) })
  const prefs = await loadWithTimeout(persistence, APPEARANCE_LOAD_TIMEOUT_MS, DEFAULT_APPEARANCE)

  applyAppearance(prefs, {
    colorMode: useColorMode(),
    appConfig: useAppConfig(),
    stylesheet: themeStyleElement(document)
  })
  useState('appearance', () => prefs).value = prefs
})
