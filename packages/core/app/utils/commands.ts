// Pure module (no `#imports`): runs under plain node vitest.

/** A command of the app (`useCommands().register`): in the ⌘K palette, and on a shortcut. */
export interface AppCommand {
  /** Unique: registering an id again replaces the earlier command. */
  id: string
  label: string
  /** An Iconify icon name, such as `i-lucide-plus`. */
  icon?: string
  /**
   * Nuxt UI's shortcut format: modifiers then one key, joined by `_`, such as `meta_shift_n`.
   * `meta` is ⌘ on macOS and Ctrl elsewhere. The app's own shortcuts (⌘K, ⌘, and the menu's
   * ⌘Q, ⌘W, ⌘C…) are refused.
   */
  shortcut?: string
  /** Whether the shortcut works while the user types in a field (default: it does not). */
  whileTyping?: boolean
  /**
   * `false` keeps the command from the assistant panel's assistant (kit ADR 0010), which can run
   * the others once the user approves; by default it can.
   */
  assistant?: false
  run: () => void | Promise<void>
}

/** What `defineShortcuts` takes for one shortcut. */
export interface ShortcutHandler {
  handler: () => void
  usingInput: boolean
}

/** A palette entry for a command, in the shape `UCommandPalette` groups take. */
export interface CommandItem {
  label: string
  icon?: string
  kbds?: string[]
  onSelect: () => void
}

const MODIFIERS = ['meta', 'ctrl', 'alt', 'shift'] as const
const KEY = /^(?:[a-z0-9]|f(?:[1-9]|1[0-2])|enter|escape|space|tab|backspace|delete|arrow(?:up|down|left|right)|[,./;'[\]\\=`])$/

// Taken before the page sees them: the host's menu (Settings, the Edit, View and Window
// menus, Hide, Quit) and the palette itself. Off macOS the menu's keys are Ctrl ones, which a
// `ctrl_` shortcut is checked against too, plus redo (Ctrl+Y), the dev tools (Ctrl+Shift+I),
// full screen (F11) and Alt+F4.
const RESERVED = new Set([
  'meta_y',
  'meta_shift_i',
  'f11',
  'alt_f4',
  'meta_k',
  'meta_,',
  'meta_q',
  'meta_w',
  'meta_h',
  'meta_alt_h',
  'meta_m',
  'meta_z',
  'meta_shift_z',
  'meta_x',
  'meta_c',
  'meta_v',
  'meta_alt_shift_v',
  'meta_a',
  'meta_r',
  'meta_shift_r',
  'meta_alt_i',
  'meta_ctrl_f'
])

/** `shortcut` with its modifiers in one order (`shift_meta_z` is `meta_shift_z`), or `undefined`. */
function normalizeShortcut(shortcut: string): string | undefined {
  const parts = shortcut.split('_')
  const key = parts.pop()
  // A key of `_` itself would split away: such shortcuts are not supported.
  if (key === undefined || !KEY.test(key)) return undefined
  const modifiers = new Set<string>()
  for (const part of parts) {
    if (!(MODIFIERS as readonly string[]).includes(part) || modifiers.has(part)) return undefined
    modifiers.add(part)
  }
  return [...MODIFIERS.filter(modifier => modifiers.has(modifier)), key].join('_')
}

const isFunctionKey = (key: string): boolean => /^f\d+$/.test(key)

/** Whether the app already uses `normalized`, as it is or, for a Ctrl shortcut, as the menu's Ctrl key. */
function isReserved(normalized: string): boolean {
  const parts = normalized.split('_')
  const asMeta = parts.includes('ctrl') && !parts.includes('meta')
    ? normalizeShortcut(parts.map(part => (part === 'ctrl' ? 'meta' : part)).join('_'))
    : undefined
  return RESERVED.has(normalized) || (asMeta !== undefined && RESERVED.has(asMeta))
}

/** Throws unless `command` is one `useCommands().register` takes. */
export function checkCommand(command: AppCommand): void {
  const { id, label, run, shortcut } = command ?? ({} as Partial<AppCommand>)
  if (typeof id !== 'string' || id === '') throw new Error('A command needs an id.')
  if (typeof label !== 'string' || label.trim() === '') throw new Error(`Command "${id}" needs a label.`)
  if (typeof run !== 'function') throw new Error(`Command "${id}" needs a run function.`)
  if (shortcut === undefined) return
  const normalized = typeof shortcut === 'string' ? normalizeShortcut(shortcut) : undefined
  if (normalized === undefined) {
    throw new Error(
      `Command "${id}" has a shortcut that is not one: ${JSON.stringify(shortcut)}. Use modifiers (meta, ctrl, alt, shift) then one key, joined by "_", such as "meta_shift_n".`
    )
  }
  if (isReserved(normalized)) {
    throw new Error(`Command "${id}": the app already uses the shortcut ${JSON.stringify(shortcut)}.`)
  }
  const parts = normalized.split('_')
  if (!isFunctionKey(parts.at(-1)!) && !parts.some(part => part === 'meta' || part === 'ctrl' || part === 'alt')) {
    throw new Error(
      `Command "${id}": a shortcut needs meta, ctrl or alt, unless its key is a function key; ${JSON.stringify(shortcut)} is typing.`
    )
  }
}

/** `list` with `command` last, in place of an earlier command of the same id. */
export function addCommand(list: readonly AppCommand[], command: AppCommand): AppCommand[] {
  return [...list.filter(item => item.id !== command.id), command]
}

/** `list` without `command` itself: a later command of its id stays. */
export function removeCommand(list: readonly AppCommand[], command: AppCommand): AppCommand[] {
  return list.filter(item => item !== command)
}

/**
 * Checks `command` and adds it to `list`; returns the function that removes it. `onDispose` is
 * the registering scope's (`onScopeDispose`): the command goes when the scope ends, unless a
 * newer command of its id replaced it.
 */
export function registerCommand(
  list: { value: AppCommand[] },
  command: AppCommand,
  onDispose?: (remove: () => void) => void
): () => void {
  checkCommand(command)
  list.value = addCommand(list.value, command)
  const remove = (): void => {
    list.value = removeCommand(list.value, command)
  }
  onDispose?.(remove)
  return remove
}

/** Runs `command`, reporting a failure rather than throwing from a key press or a palette pick. */
function runSafely(command: AppCommand): void {
  const failed = (error: unknown) => console.error(`[commands] "${command.id}" failed`, error)
  try {
    Promise.resolve(command.run()).catch(failed)
  } catch (error) {
    failed(error)
  }
}

/** `defineShortcuts`' config for the commands' shortcuts: a shortcut runs the last command registered with it. */
export function shortcutsConfig(list: readonly AppCommand[]): Record<string, ShortcutHandler> {
  const config: Record<string, ShortcutHandler> = {}
  for (const command of list) {
    const key = command.shortcut === undefined ? undefined : normalizeShortcut(command.shortcut)
    if (key === undefined) continue
    config[key] = { handler: () => runSafely(command), usingInput: command.whileTyping === true }
  }
  return config
}

/** The most commands, and the longest id or label, the host takes from a page (ADR 0010). */
const MAX_ASSISTANT_COMMANDS = 100
const MAX_ASSISTANT_TEXT = 100

/** What the page offers the assistant (`window.desktop.setCommands`): the latest first, as ids and labels. */
export function assistantCommands(list: readonly AppCommand[]): { id: string, label: string }[] {
  return [...list]
    .reverse()
    .filter(command => command.assistant !== false && command.id.length <= MAX_ASSISTANT_TEXT)
    .slice(0, MAX_ASSISTANT_COMMANDS)
    .map(command => ({ id: command.id, label: command.label.slice(0, MAX_ASSISTANT_TEXT) }))
}

/** Runs the command `id` the host asked for, and waits for it; throws for one the assistant may not run. */
export async function runAssistantCommand(list: readonly AppCommand[], id: string): Promise<void> {
  const command = list.find(item => item.id === id && item.assistant !== false)
  if (!command) throw new Error(`The page has no command ${JSON.stringify(id)}.`)
  await command.run()
}

/** The palette's "Commands" group items: the latest registered first, with their keys. */
export function commandItems(list: readonly AppCommand[]): CommandItem[] {
  return [...list].reverse().map((command) => {
    const key = command.shortcut === undefined ? undefined : normalizeShortcut(command.shortcut)
    return {
      label: command.label,
      icon: command.icon,
      kbds: key?.split('_'),
      onSelect: () => runSafely(command)
    }
  })
}
