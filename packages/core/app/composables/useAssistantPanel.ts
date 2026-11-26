import assistantPanel from '#build/desktop/assistant-panel'
import { ASSISTANT_PANEL_STORAGE_KEY, assistantPanelOpenFrom } from '../utils/assistant-panel'

// Below this width the panel is a slideover with its own open state (Nuxt UI's `lg`).
const WIDE = '(min-width: 1024px)'

/**
 * The shell's assistant panel (`ctx.addAssistantPanel`): whether the app has one, its label and
 * icon, and whether it shows. The navbar's toggle and ⌘J call `toggle()`; a page can `open()` it.
 * Wide windows show it beside the page (its open state persists); narrow ones as a slideover.
 */
export function useAssistantPanel() {
  const open = useState('assistant-panel-open', () =>
    import.meta.client ? assistantPanelOpenFrom(localStorage.getItem(ASSISTANT_PANEL_STORAGE_KEY)) : false
  )
  const narrowOpen = useState('assistant-panel-narrow-open', () => false)
  const wide = (): boolean => !import.meta.client || window.matchMedia(WIDE).matches

  const setOpen = (value: boolean): void => {
    if (wide()) open.value = value
    else narrowOpen.value = value
  }

  return {
    /** Whether a plugin added the app's assistant panel. */
    available: assistantPanel !== null,
    label: assistantPanel?.label,
    icon: assistantPanel?.icon,
    /** Shown beside the page (wide windows). */
    isOpen: open,
    /** Shown as a slideover (narrow windows). */
    narrowOpen,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!(wide() ? open.value : narrowOpen.value))
  }
}
