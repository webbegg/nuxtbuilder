import { describe, expect, it, vi } from 'vitest'
import { attachWindowGuards, buildMainWindowOptions, type GuardedWebContents } from './main-window'

const ORIGIN = 'http://127.0.0.1:4000'

const BASE = {
  platform: 'linux' as NodeJS.Platform,
  dark: true,
  theme: 'mono' as const,
  icon: '/res/icon.png',
  preloadPath: '/app/out/preload/index.js'
}

describe('buildMainWindowOptions', () => {
  it('sizes the window 1200x800 with an 800x600 minimum, hidden until ready', () => {
    expect(buildMainWindowOptions(BASE)).toMatchObject({
      width: 1200,
      height: 800,
      minWidth: 800,
      minHeight: 600,
      show: false,
      autoHideMenuBar: true
    })
  })

  it('opens at the given bounds, restored from the last session', () => {
    const options = buildMainWindowOptions({
      ...BASE,
      bounds: { x: 40, y: 60, width: 1000, height: 700 }
    })
    expect(options).toMatchObject({ x: 40, y: 60, width: 1000, height: 700, minWidth: 800 })
  })

  it('sets the icon on linux only', () => {
    expect(buildMainWindowOptions(BASE).icon).toBe('/res/icon.png')
    expect(buildMainWindowOptions({ ...BASE, platform: 'win32' })).not.toHaveProperty('icon')
    expect(buildMainWindowOptions({ ...BASE, platform: 'darwin' })).not.toHaveProperty('icon')
  })

  it('applies the chrome options for the platform, colour mode and theme', () => {
    expect(buildMainWindowOptions(BASE)).toMatchObject({
      titleBarStyle: 'hidden',
      backgroundColor: '#0a0a0a',
      titleBarOverlay: { symbolColor: '#f8fafc' }
    })
    expect(buildMainWindowOptions({ ...BASE, platform: 'darwin', dark: false })).toMatchObject({
      titleBarStyle: 'hiddenInset',
      backgroundColor: '#ffffff'
    })
  })

  it('isolates the renderer: sandboxed, context isolated, no node integration, preload set', () => {
    expect(buildMainWindowOptions(BASE).webPreferences).toEqual({
      preload: '/app/out/preload/index.js',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    })
  })
})

function setup(): {
  openExternal: ReturnType<typeof vi.fn>
  openHandler: (details: { url: string }) => { action: string }
  navigate: (url: string) => { prevented: boolean }
} {
  const openExternal = vi.fn()
  let openHandler: ((details: { url: string }) => { action: string }) | undefined
  let willNavigate: ((event: { preventDefault(): void }, url: string) => void) | undefined
  const webContents: GuardedWebContents = {
    setWindowOpenHandler: (handler) => {
      openHandler = handler
    },
    on: (event, listener) => {
      if (event === 'will-navigate') willNavigate = listener
    }
  }
  attachWindowGuards(webContents, { nuxtUrl: `${ORIGIN}/some/page`, openExternal })
  return {
    openExternal,
    openHandler: (details) => openHandler!(details),
    navigate: (url) => {
      let prevented = false
      willNavigate!({ preventDefault: () => (prevented = true) }, url)
      return { prevented }
    }
  }
}

describe('attachWindowGuards: window open', () => {
  it.each(['https://example.com/a', 'http://example.com', 'HTTPS://EXAMPLE.COM'])(
    'opens %s in the system browser and denies the window',
    (url) => {
      const { openExternal, openHandler } = setup()
      expect(openHandler({ url })).toEqual({ action: 'deny' })
      expect(openExternal).toHaveBeenCalledWith(url)
    }
  )

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'mailto:a@b.c', 'about:blank'])(
    'denies %s without opening it externally',
    (url) => {
      const { openExternal, openHandler } = setup()
      expect(openHandler({ url })).toEqual({ action: 'deny' })
      expect(openExternal).not.toHaveBeenCalled()
    }
  )
})

describe('attachWindowGuards: navigation', () => {
  it('allows navigation within the Nuxt origin', () => {
    const { navigate } = setup()
    expect(navigate(`${ORIGIN}/other`).prevented).toBe(false)
  })

  it.each(['http://example.com/', 'http://127.0.0.1:4001/', 'https://127.0.0.1:4000/'])(
    'blocks navigation to %s',
    (url) => {
      const { navigate } = setup()
      expect(navigate(url).prevented).toBe(true)
    }
  )
})
