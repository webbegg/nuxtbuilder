import { describe, expect, it } from 'vitest'
import { checkTrayConfig, TRAY_POPOVER_BOUNDS } from './shared'

describe('checkTrayConfig', () => {
  it('accepts every left click mode, and a popover with an app page', () => {
    for (const tray of [
      {},
      { icon: 'build/trayTemplate.png', tooltip: 'Notes' },
      { leftClick: 'menu' },
      { leftClick: 'toggle-window' },
      { leftClick: 'popover', popover: { route: '/nudge' } },
      { leftClick: 'popover', popover: { route: '/nudge/today?tab=1', width: 320, height: 520 } },
      { leftClick: 'popover', popover: { route: '/', ...TRAY_POPOVER_BOUNDS.min } },
      { leftClick: 'popover', popover: { route: '/', ...TRAY_POPOVER_BOUNDS.max } }
    ]) {
      expect(() => checkTrayConfig(tray), JSON.stringify(tray)).not.toThrow()
    }
  })

  it('refuses a left click mode it does not know', () => {
    expect(() => checkTrayConfig({ leftClick: 'window' })).toThrow(
      'desktop.tray.leftClick must be "menu", "toggle-window" or "popover"; got "window".'
    )
  })

  it('refuses a popover left click without a popover page', () => {
    expect(() => checkTrayConfig({ leftClick: 'popover' })).toThrow(
      /desktop\.tray\.popover\.route must be a page of the app/
    )
  })

  it('refuses a popover nothing opens', () => {
    expect(() => checkTrayConfig({ popover: { route: '/nudge' } })).toThrow(
      'desktop.tray.popover is set, but only opens with desktop.tray.leftClick: "popover".'
    )
  })

  // The route loads in a window of the app: it must stay on the app's own origin.
  it('refuses a popover route that is not a page path of the app', () => {
    for (const route of ['nudge', '', '//evil.example/x', '/\\evil.example', 'https://evil.example/', '/a b', 7]) {
      expect(() => checkTrayConfig({ leftClick: 'popover', popover: { route } }), String(route)).toThrow(
        /desktop\.tray\.popover\.route must be a page of the app/
      )
    }
  })

  it('refuses a popover size out of bounds or not a whole number of pixels', () => {
    const { min, max } = TRAY_POPOVER_BOUNDS
    for (const size of [
      { width: min.width - 1 },
      { width: max.width + 1 },
      { height: min.height - 1 },
      { height: max.height + 1 },
      { width: 320.5 },
      { height: Number.NaN },
      { width: '320' }
    ]) {
      expect(
        () => checkTrayConfig({ leftClick: 'popover', popover: { route: '/nudge', ...size } }),
        JSON.stringify(size)
      ).toThrow(/desktop\.tray\.popover\.(width|height) must be a whole number of pixels from \d+ to \d+/)
    }
  })

  it('refuses a tray section that is not an object', () => {
    for (const tray of [null, 'popover', 1]) {
      expect(() => checkTrayConfig(tray), String(tray)).toThrow(/desktop\.tray must be an object/)
    }
  })
})
