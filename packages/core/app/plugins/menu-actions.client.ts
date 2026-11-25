import { handleMenuActions } from '../utils/menu-actions'

// The application menu's commands (Settings… / Cmd+,), sent by the desktop host.
export default defineNuxtPlugin(() => {
  const settings = useSettings()
  handleMenuActions(useDesktop(), { openSettings: () => settings.open() })
})
