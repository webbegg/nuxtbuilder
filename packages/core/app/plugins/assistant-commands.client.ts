import { assistantCommands, runAssistantCommand } from '../utils/commands'

// The page's commands for the assistant panel's assistant (kit ADR 0010): the list goes to the
// host whenever it changes, and the host's requests run them. Only the main window's list counts.
export default defineNuxtPlugin(() => {
  const desktop = useDesktop()
  if (!desktop?.setCommands) return
  const { commands } = useCommands()
  watch(
    () => JSON.stringify(assistantCommands(commands.value)),
    (list) => {
      desktop.setCommands(JSON.parse(list)).catch((error: unknown) => {
        console.error('[commands] could not send the commands to the host', error)
      })
    },
    { immediate: true }
  )
  desktop.onRunCommand(id => runAssistantCommand(commands.value, id))
})
