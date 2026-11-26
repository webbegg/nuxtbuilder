import { describe, expect, it } from 'vitest'
import { ASSISTANT_PANEL_STORAGE_KEY, assistantPanelOpenFrom } from './assistant-panel'

describe('assistantPanelOpenFrom', () => {
  // Nuxt UI keeps the panel's size and collapsed state under this key (dashboard group storage).
  it('reads the key the shell\'s dashboard group writes for the assistant sidebar', () => {
    expect(ASSISTANT_PANEL_STORAGE_KEY).toBe('nuxtbuilder-shell-sidebar-assistant')
  })

  it('is open when the saved state is not collapsed', () => {
    expect(assistantPanelOpenFrom('{"size":24,"collapsed":false}')).toBe(true)
    expect(assistantPanelOpenFrom('{"size":24,"collapsed":true}')).toBe(false)
  })

  it('starts closed with nothing saved, or something it cannot read', () => {
    for (const raw of [null, '', 'not json', '42', '{"size":24}', '{"collapsed":"no"}']) {
      expect(assistantPanelOpenFrom(raw)).toBe(false)
    }
  })
})
