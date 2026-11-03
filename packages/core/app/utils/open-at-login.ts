// Pure module (no `#imports`): the desktop bridge is injected so it runs under node vitest.

// Mirrored in packages/electron/src/main/login-item.ts (`LoginItemState`).
export const LOGIN_ITEM_STATES = ['enabled', 'disabled', 'requires-approval', 'unsupported'] as const

export type LoginItemState = (typeof LOGIN_ITEM_STATES)[number]

export interface DesktopOpenAtLoginApi {
  getOpenAtLogin(): Promise<LoginItemState>
  setOpenAtLogin(enabled: boolean): Promise<LoginItemState>
}

/** What Settings → General shows for open at login. */
export interface OpenAtLoginView {
  /** Hidden while loading and when open at login is unsupported (or in dev). */
  visible: boolean
  checked: boolean
  /** Shown under the switch, e.g. when macOS needs the user's approval. */
  message?: string
}

function parseState(raw: unknown): LoginItemState {
  return typeof raw === 'string' && (LOGIN_ITEM_STATES as readonly string[]).includes(raw)
    ? (raw as LoginItemState)
    : 'unsupported'
}

/**
 * Maps the login-item state to the switch. `requires-approval` stays on (the item is
 * registered; switching it off removes it) and says where the user approves it.
 */
export function openAtLoginView(state: LoginItemState | undefined): OpenAtLoginView {
  switch (state) {
    case 'enabled':
      return { visible: true, checked: true }
    case 'disabled':
      return { visible: true, checked: false }
    case 'requires-approval':
      return {
        visible: true,
        checked: true,
        message: 'Open at login needs your approval in System Settings → General → Login Items.'
      }
    default:
      return { visible: false, checked: false }
  }
}

/** Never throws: no bridge, an older host or a failed read all count as `unsupported`. */
export async function loadOpenAtLogin(
  desktop: Partial<Pick<DesktopOpenAtLoginApi, 'getOpenAtLogin'>> | undefined
): Promise<LoginItemState> {
  if (typeof desktop?.getOpenAtLogin !== 'function') return 'unsupported'
  try {
    return parseState(await desktop.getOpenAtLogin())
  } catch {
    return 'unsupported'
  }
}

/** Switches open at login; resolves with the state the host reports afterwards. */
export async function changeOpenAtLogin(
  desktop: Partial<Pick<DesktopOpenAtLoginApi, 'setOpenAtLogin'>> | undefined,
  enabled: boolean
): Promise<LoginItemState> {
  if (typeof desktop?.setOpenAtLogin !== 'function') {
    throw new Error('Open at login is not available')
  }
  return parseState(await desktop.setOpenAtLogin(enabled))
}

/**
 * Toast payload shown when switching fails (the switch is re-read from the OS). It never
 * includes the raw error: IPC errors carry Electron's prefix and file paths.
 */
export function openAtLoginErrorToast() {
  return {
    title: 'Could not change open at login',
    description: 'The setting was left as it was.',
    color: 'error' as const
  }
}
