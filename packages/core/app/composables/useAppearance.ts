import { applyAppearance, DEFAULT_APPEARANCE, themeStyleElement, updateAppearance, type Appearance } from '../utils/appearance'
import { safeStorage, selectPersistence } from '../utils/appearance-persistence'

/**
 * UI-facing appearance state. Wiring only: merge/apply/rollback logic lives in
 * `updateAppearance` and persistence selection in `selectPersistence` (both unit tested).
 * `update` rejects when saving fails; the previous value is re-applied first.
 */
export function useAppearance() {
  const appearance = useState<Appearance>('appearance', () => ({ ...DEFAULT_APPEARANCE }))
  const colorMode = useColorMode()
  const appConfig = useAppConfig()

  function update(patch: Partial<Appearance>): Promise<Appearance> {
    const persistence = selectPersistence({ desktop: window.desktop, storage: safeStorage(() => window.localStorage) })
    return updateAppearance({
      current: appearance.value,
      patch,
      apply: (prefs) => {
        appearance.value = prefs
        applyAppearance(prefs, { colorMode, appConfig, stylesheet: themeStyleElement(document) })
      },
      save: prefs => persistence.save(prefs)
    })
  }

  return { appearance: readonly(appearance), update }
}
