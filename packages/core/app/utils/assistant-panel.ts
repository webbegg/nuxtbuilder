// Pure module (no `#imports`): runs under plain node vitest.

/** Where the shell keeps the assistant panel's open state and width (`localStorage`). */
export const ASSISTANT_PANEL_STORAGE_KEY = 'nuxtbuilder-assistant-panel'

/** The panel's width bounds and default, in rem. */
export const ASSISTANT_PANEL_MIN_WIDTH = 18
export const ASSISTANT_PANEL_DEFAULT_WIDTH = 24
export const ASSISTANT_PANEL_MAX_WIDTH = 40

export interface AssistantPanelState {
  open: boolean
  /** In rem. */
  width: number
}

const clampWidth = (width: number): number =>
  Math.min(ASSISTANT_PANEL_MAX_WIDTH, Math.max(ASSISTANT_PANEL_MIN_WIDTH, width))

/** The saved state (`localStorage`), or closed at the default width when there is none to read. */
export function readAssistantPanelState(raw: string | null): AssistantPanelState {
  const fallback = { open: false, width: ASSISTANT_PANEL_DEFAULT_WIDTH }
  if (!raw) return fallback
  let saved: unknown
  try {
    saved = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (typeof saved !== 'object' || saved === null) return fallback
  const { open, width } = saved as Record<string, unknown>
  return {
    open: open === true,
    width: typeof width === 'number' && Number.isFinite(width) ? clampWidth(width) : ASSISTANT_PANEL_DEFAULT_WIDTH
  }
}

/**
 * The width while the user drags the panel's handle, on its left edge: moving left widens it.
 * Pointer positions are in pixels, the width in rem (`remPx` pixels each), kept within bounds.
 */
export function resizedAssistantPanelWidth({
  startWidth,
  startX,
  x,
  remPx
}: {
  startWidth: number
  startX: number
  x: number
  remPx: number
}): number {
  return clampWidth(startWidth + (startX - x) / remPx)
}
