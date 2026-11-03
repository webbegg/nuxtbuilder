import type { LoginItem, LoginItemState } from './login-item'

export interface LoginItemHandlersOptions<E> {
  loginItem: LoginItem
  /** Throws when the IPC sender is not trusted. */
  guard: (event: E) => void
}

export interface LoginItemHandlers<E> {
  get(event: E): Promise<LoginItemState>
  set(event: E, payload: unknown): Promise<LoginItemState>
}

/**
 * Guarded, Electron-free logic behind the `desktop:get-open-at-login` and
 * `desktop:set-open-at-login` IPC channels.
 */
export function createLoginItemHandlers<E>({
  loginItem,
  guard
}: LoginItemHandlersOptions<E>): LoginItemHandlers<E> {
  return {
    async get(event) {
      guard(event)
      return loginItem.getState()
    },
    async set(event, payload) {
      guard(event)
      if (typeof payload !== 'boolean') throw new Error('Invalid open-at-login value')
      return loginItem.setEnabled(payload)
    }
  }
}
