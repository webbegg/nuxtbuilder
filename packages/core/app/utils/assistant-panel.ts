// Pure module (no `#imports`): runs under plain node vitest.

/**
 * Where Nuxt UI keeps the assistant panel's size and collapsed state: the shell's dashboard group
 * (`storage-key="nuxtbuilder-shell"`, `local`) plus the sidebar's id (`assistant`).
 */
export const ASSISTANT_PANEL_STORAGE_KEY = 'nuxtbuilder-shell-sidebar-assistant'

/**
 * Whether the panel was left open, from the saved state (`localStorage`). Nuxt UI reads the same
 * entry, so the toggle starts in step with the panel. Closed with nothing saved.
 */
export function assistantPanelOpenFrom(raw: string | null): boolean {
  if (!raw) return false
  try {
    const saved: unknown = JSON.parse(raw)
    return typeof saved === 'object' && saved !== null && (saved as { collapsed?: unknown }).collapsed === false
  } catch {
    return false
  }
}
