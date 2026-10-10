// Pure module (no `#imports`): ports and adapters are injected so they run under node vitest.
import { DEFAULT_APPEARANCE, parseAppearance, type Appearance } from './appearance'

export const APPEARANCE_STORAGE_KEY = 'nuxt-desktop:appearance'

/** Upper bound for the startup wait on stored preferences before falling back to defaults. */
export const APPEARANCE_LOAD_TIMEOUT_MS = 1500

export interface AppearancePersistence {
  load(): Promise<Appearance>
  save(prefs: Appearance): Promise<Appearance>
}

export interface DesktopAppearanceApi {
  getAppearance(): Promise<Appearance>
  setAppearance(prefs: Appearance): Promise<Appearance>
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export function createDesktopPersistence(api: DesktopAppearanceApi): AppearancePersistence {
  return {
    load: () => api.getAppearance(),
    save: prefs => api.setAppearance(prefs)
  }
}

/**
 * Browser fallback. Never throws: unavailable or corrupt storage yields defaults on load
 * and an in-memory result on save, so the UI keeps working.
 */
export function createLocalStoragePersistence(
  storage: StorageLike | undefined,
  key: string = APPEARANCE_STORAGE_KEY
): AppearancePersistence {
  return {
    async load() {
      try {
        const text = storage?.getItem(key)
        return text ? parseAppearance(JSON.parse(text)) : { ...DEFAULT_APPEARANCE }
      } catch {
        return { ...DEFAULT_APPEARANCE }
      }
    },
    async save(prefs) {
      try {
        storage?.setItem(key, JSON.stringify(prefs))
      } catch {
        // Storage unavailable (private mode, quota): the preference stays in-memory only.
      }
      return prefs
    }
  }
}

/**
 * Reads storage through a getter that may throw (e.g. `window.localStorage` raises a
 * SecurityError when site storage is blocked). Returns undefined instead of throwing.
 */
export function safeStorage(get: () => StorageLike | undefined): StorageLike | undefined {
  try {
    return get()
  } catch {
    return undefined
  }
}

/** Runtime capability detection: the desktop adapter needs both appearance methods. */
export function selectPersistence({
  desktop,
  storage
}: {
  desktop: Partial<DesktopAppearanceApi> | undefined
  storage: StorageLike | undefined
}): AppearancePersistence {
  if (typeof desktop?.getAppearance === 'function' && typeof desktop.setAppearance === 'function') {
    return createDesktopPersistence(desktop as DesktopAppearanceApi)
  }
  return createLocalStoragePersistence(storage)
}

/** Resolves with stored preferences, or defaults on rejection/timeout. Never rejects. */
export function loadWithTimeout(
  persistence: AppearancePersistence,
  ms: number,
  defaults: Appearance
): Promise<Appearance> {
  return new Promise((resolve) => {
    const fallback = (): void => resolve({ ...defaults })
    const timer = setTimeout(fallback, ms)
    persistence
      .load()
      .then((prefs) => {
        clearTimeout(timer)
        resolve(prefs)
      })
      .catch(() => {
        clearTimeout(timer)
        fallback()
      })
  })
}
