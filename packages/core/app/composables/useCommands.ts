import { registerCommand, type AppCommand } from '../utils/commands'

/**
 * The app's commands: each one is in the ⌘K palette ("Commands") and, with a `shortcut`, runs on
 * that key anywhere in the window (not while the user types in a field, unless `whileTyping`).
 *
 * `register` returns the function that removes the command. Called in a component's setup (a
 * page), the command lives as long as the component does; in a Nuxt plugin, as long as the app.
 * Registering an id again replaces the earlier command, and a shortcut runs the command
 * registered last with it, so a page can take over a key while it shows. An invalid command, a
 * shortcut without meta, ctrl or alt (but for a function key), or one the app already uses (⌘K,
 * ⌘, and the menu's) throws.
 */
export function useCommands() {
  const commands = useState<AppCommand[]>('app-commands', () => [])

  const register = (command: AppCommand): (() => void) =>
    registerCommand(commands, markRaw({ ...command }), getCurrentScope() ? onScopeDispose : undefined)

  return { commands: readonly(commands), register }
}
