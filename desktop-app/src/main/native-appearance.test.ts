import { describe, expect, it, vi, type Mock } from 'vitest'
import type { Appearance } from './appearance-store'
import { createNativeAppearance, type WindowLike } from './native-appearance'

const ZINC_DARK: Appearance = { colorMode: 'dark', primary: 'violet', neutral: 'zinc' }
const LIGHT: Appearance = { colorMode: 'light', primary: 'violet', neutral: 'zinc' }

function fakeWindow(destroyed = false): WindowLike & {
  setBackgroundColor: Mock
  setTitleBarOverlay: Mock
} {
  return {
    isDestroyed: () => destroyed,
    setBackgroundColor: vi.fn(),
    setTitleBarOverlay: vi.fn()
  }
}

function setup(
  options: { platform?: NodeJS.Platform; dark?: boolean; windows?: WindowLike[] } = {}
): {
  nativeTheme: { themeSource: 'system' | 'light' | 'dark'; shouldUseDarkColors: boolean }
  windows: WindowLike[]
  native: ReturnType<typeof createNativeAppearance>
} {
  const { platform = 'linux', dark = true, windows = [fakeWindow()] } = options
  const nativeTheme = { themeSource: 'system' as const, shouldUseDarkColors: dark }
  const native = createNativeAppearance({
    initial: ZINC_DARK,
    nativeTheme,
    getWindows: () => windows,
    platform
  })
  return { nativeTheme, windows, native }
}

describe('applyThemeSource', () => {
  it('sets themeSource to the current color mode without touching windows', () => {
    const win = fakeWindow()
    const { nativeTheme, native } = setup({ windows: [win] })
    native.applyThemeSource()
    expect(nativeTheme.themeSource).toBe('dark')
    expect(win.setBackgroundColor).not.toHaveBeenCalled()
  })
})

describe('current', () => {
  it('returns the initial preferences, then the last applied ones', () => {
    const { native } = setup()
    expect(native.current()).toBe(ZINC_DARK)
    native.apply(LIGHT)
    expect(native.current()).toBe(LIGHT)
  })
})

describe('apply', () => {
  it('sets themeSource to the new color mode and syncs the windows', () => {
    const win = fakeWindow()
    const { nativeTheme, native } = setup({ windows: [win] })
    nativeTheme.shouldUseDarkColors = false
    native.apply(LIGHT)
    expect(nativeTheme.themeSource).toBe('light')
    expect(win.setBackgroundColor).toHaveBeenCalledWith('#ffffff')
  })

  it('uses the new neutral color on the next sync', () => {
    const win = fakeWindow()
    const { native } = setup({ windows: [win] })
    native.apply({ ...ZINC_DARK, neutral: 'stone' })
    expect(win.setBackgroundColor).toHaveBeenCalledWith('#1c1917')
  })
})

describe('sync', () => {
  it('sets the dark background and title bar overlay on every window', () => {
    const [a, b] = [fakeWindow(), fakeWindow()]
    const { native } = setup({ windows: [a, b] })
    native.sync()
    for (const win of [a, b]) {
      expect(win.setBackgroundColor).toHaveBeenCalledWith('#18181b')
      expect(win.setTitleBarOverlay).toHaveBeenCalledWith({
        color: '#01000000',
        symbolColor: '#f8fafc',
        height: 64
      })
    }
  })

  it('reads shouldUseDarkColors at call time', () => {
    const win = fakeWindow()
    const { nativeTheme, native } = setup({ windows: [win] })
    native.sync()
    nativeTheme.shouldUseDarkColors = false
    native.sync()
    expect(win.setBackgroundColor.mock.calls).toEqual([['#18181b'], ['#ffffff']])
  })

  it('skips destroyed windows', () => {
    const destroyed = fakeWindow(true)
    const alive = fakeWindow()
    const { native } = setup({ windows: [destroyed, alive] })
    native.sync()
    expect(destroyed.setBackgroundColor).not.toHaveBeenCalled()
    expect(destroyed.setTitleBarOverlay).not.toHaveBeenCalled()
    expect(alive.setBackgroundColor).toHaveBeenCalledOnce()
  })

  it('sets the background but no title bar overlay on macOS', () => {
    const win = fakeWindow()
    const { native } = setup({ platform: 'darwin', windows: [win] })
    native.sync()
    expect(win.setBackgroundColor).toHaveBeenCalledWith('#18181b')
    expect(win.setTitleBarOverlay).not.toHaveBeenCalled()
  })

  it('does nothing when there are no windows', () => {
    const { native } = setup({ windows: [] })
    expect(() => native.sync()).not.toThrow()
  })
})
