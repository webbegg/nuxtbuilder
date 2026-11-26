import { describe, expect, it, vi } from 'vitest'
import { applyAppearance } from './appearance'
import { THEME_IDS } from './theme'
import { FLOATING_SURFACES, UI_DEFAULTS } from './ui-defaults'

type Slots = Record<string, Record<string, unknown> & { slots?: Record<string, string> }>

const slotClass = (ui: Slots, component: string, slot: string) => ui[component]?.slots?.[slot] ?? ''

describe('ui defaults', () => {
  it('opts every floating surface out of the window drag region', () => {
    // App-region hit-testing ignores z-index: a popup over the navbar would drag the window.
    for (const [component, slots] of Object.entries(FLOATING_SURFACES)) {
      for (const slot of slots) {
        expect(slotClass(UI_DEFAULTS as Slots, component, slot), `${component}.${slot}`).toMatch(/(^| )no-drag( |$)/)
      }
    }
  })

  it('covers the overlays and popups Nuxt UI renders over the title bar', () => {
    expect(Object.keys(FLOATING_SURFACES).sort()).toEqual([
      'contextMenu',
      'drawer',
      'dropdownMenu',
      'inputMenu',
      'modal',
      'navigationMenu',
      'popover',
      'select',
      'selectMenu',
      'slideover',
      'toast',
      'tooltip'
    ])
  })

  it('gives buttons press feedback that reduced motion turns off', () => {
    const base = slotClass(UI_DEFAULTS as Slots, 'button', 'base')
    expect(base).toMatch(/(^| )motion-safe:\S*active:scale-\[0\.97\]( |$)/)
  })

  // Nuxt UI hides them below `lg` (1024px), where a desktop window often is: it always has a keyboard.
  it('shows the command palette\'s shortcut keys at every window width', () => {
    expect(slotClass(UI_DEFAULTS as Slots, 'commandPalette', 'itemTrailingKbds')).toBe('inline-flex')
  })

  it('swaps the skeleton pulse for the stepped animation', () => {
    expect((UI_DEFAULTS as Slots).skeleton?.base).toContain('animate-skeleton')
  })

  it('keeps every color transition Nuxt UI buttons had', () => {
    // `transition-colors` covers these; the press scale must not drop any of them.
    const base = slotClass(UI_DEFAULTS as Slots, 'button', 'base')
    for (const property of ['color', 'background-color', 'border-color', 'outline-color', 'text-decoration-color', 'fill', 'stroke']) {
      expect(base, property).toMatch(new RegExp(`transition-\\[(?:[^\\]]*,)?${property}(,|\\])`))
    }
  })

  it('is what app.config.ts declares', async () => {
    vi.stubGlobal('defineAppConfig', (config: unknown) => config)
    try {
      const module = await import('../app.config')
      const ui = (module.default as unknown as { ui: Record<string, unknown> }).ui
      for (const [component, value] of Object.entries(UI_DEFAULTS)) {
        expect(ui[component], component).toEqual(value)
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each(THEME_IDS)('keeps the defaults under the %s theme', (theme) => {
    const ui: Record<string, unknown> = structuredClone({ colors: {}, icons: {}, ...UI_DEFAULTS })
    applyAppearance({ colorMode: 'system', theme }, {
      colorMode: { preference: 'system' },
      appConfig: { ui },
      stylesheet: { textContent: null }
    })
    for (const [component, slots] of Object.entries(FLOATING_SURFACES)) {
      for (const slot of slots) {
        expect(slotClass(ui as Slots, component, slot), `${component}.${slot}`).toMatch(/(^| )no-drag( |$)/)
      }
    }
    expect(slotClass(ui as Slots, 'button', 'base')).toContain('active:scale-[0.97]')
  })
})
