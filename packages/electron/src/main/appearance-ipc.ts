import { validateAppearance, type Appearance, type AppearanceStore } from './appearance-store'

export interface AppearanceHandlersOptions<E> {
  store: AppearanceStore
  /** Throws when the IPC sender is not trusted. */
  guard: (event: E) => void
  /** Called with the persisted preferences after a successful set. */
  onApplied: (appearance: Appearance) => void
  initial: Appearance
}

export interface AppearanceHandlers<E> {
  get(event: E): Promise<Appearance>
  set(event: E, payload: unknown): Promise<Appearance>
  current(): Appearance
}

/** Guarded, Electron-free logic behind the get/set appearance IPC channels. */
export function createAppearanceHandlers<E>({
  store,
  guard,
  onApplied,
  initial
}: AppearanceHandlersOptions<E>): AppearanceHandlers<E> {
  let current = initial

  return {
    async get(event) {
      guard(event)
      return current
    },
    async set(event, payload) {
      guard(event)
      const checked = validateAppearance(payload)
      if (!checked.ok) throw new Error('Invalid appearance')
      const saved = await store.save(checked.value)
      current = saved
      onApplied(saved)
      return saved
    },
    current: () => current
  }
}
