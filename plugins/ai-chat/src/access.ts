// A linked chat's access mode: how much Claude may do in the folder without asking. Ported
// from cclient's `src/main/access.js`. Pure: the chat page shares the modes.
import type { Options } from '@anthropic-ai/claude-agent-sdk'

/** The access modes, safest first. */
export const ACCESS_MODES = ['supervised', 'auto-accept-edits', 'full-access'] as const

export type AccessMode = (typeof ACCESS_MODES)[number]

/** The mode a linked chat starts in, and the one any unknown value falls back to: the safest. */
export const DEFAULT_ACCESS_MODE: AccessMode = 'supervised'

/** Whether `value` is one of the access modes. */
export const isAccessMode = (value: unknown): value is AccessMode =>
  (ACCESS_MODES as readonly unknown[]).includes(value)

type AccessOptions = Pick<Options, 'permissionMode' | 'allowDangerouslySkipPermissions'>

const ACCESS_OPTIONS: Record<AccessMode, AccessOptions> = {
  // Asks before every command and file change (reads in the folder need no approval).
  supervised: { permissionMode: 'default' },
  // Makes file edits without asking, and asks before anything else.
  'auto-accept-edits': { permissionMode: 'acceptEdits' },
  // Asks before nothing: the agent can run any command as the user.
  'full-access': { permissionMode: 'bypassPermissions', allowDangerouslySkipPermissions: true }
}

/** The SDK permission options of `mode`; anything but an access mode gets the safest one's. */
export function accessOptions(mode: unknown): AccessOptions {
  return { ...ACCESS_OPTIONS[isAccessMode(mode) ? mode : DEFAULT_ACCESS_MODE] }
}
