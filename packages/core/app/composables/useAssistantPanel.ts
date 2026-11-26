import assistantPanel from '#build/desktop/assistant-panel'
import {
  ASSISTANT_PANEL_DEFAULT_WIDTH,
  ASSISTANT_PANEL_STORAGE_KEY,
  readAssistantPanelState,
  type AssistantPanelState
} from '../utils/assistant-panel'

/**
 * The shell's assistant panel (`ctx.addAssistantPanel`): whether the app has one, its label and
 * icon, whether it shows and its width (rem). The navbar's toggle and ⌘J call `toggle()`; a page
 * can `open()` it. The open state and the width persist (`localStorage`).
 */
export function useAssistantPanel() {
  const state = useState<AssistantPanelState>('assistant-panel', () =>
    import.meta.client
      ? readAssistantPanelState(localStorage.getItem(ASSISTANT_PANEL_STORAGE_KEY))
      : { open: false, width: ASSISTANT_PANEL_DEFAULT_WIDTH }
  )

  const save = (): void => {
    if (import.meta.client) localStorage.setItem(ASSISTANT_PANEL_STORAGE_KEY, JSON.stringify(state.value))
  }
  const setOpen = (open: boolean): void => {
    state.value = { ...state.value, open }
    save()
  }

  return {
    /** Whether a plugin added the app's assistant panel. */
    available: assistantPanel !== null,
    label: assistantPanel?.label,
    icon: assistantPanel?.icon,
    isOpen: computed(() => state.value.open),
    width: computed(() => state.value.width),
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!state.value.open),
    /** Sets the width while the user drags; `save()` keeps it once they let go. */
    setWidth: (width: number): void => {
      state.value = { ...state.value, width }
    },
    save
  }
}
