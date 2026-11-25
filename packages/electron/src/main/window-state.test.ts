import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createWindowStateStore,
  initialWindowBounds,
  parseWindowState,
  type Rect,
  type TrackedWindow,
  type WindowStateFs
} from './window-state'

const FILE = '/user/window-state.json'
const SCREEN: Rect = { x: 0, y: 25, width: 1440, height: 875 }
const SECOND: Rect = { x: 1440, y: 0, width: 1920, height: 1080 }
const FALLBACK = { width: 1200, height: 800 }
const MINIMUM = { width: 800, height: 600 }

afterEach(() => {
  vi.useRealTimers()
})

describe('parseWindowState', () => {
  it('reads bounds and the maximized flag', () => {
    expect(
      parseWindowState({
        version: 1,
        bounds: { x: 10, y: 40, width: 900, height: 700 },
        maximized: true
      })
    ).toEqual({ bounds: { x: 10, y: 40, width: 900, height: 700 }, maximized: true })
  })

  it('rejects anything else', () => {
    expect(parseWindowState(null)).toBeUndefined()
    expect(parseWindowState({ bounds: { x: 0, y: 0, width: 0, height: 700 } })).toBeUndefined()
    expect(parseWindowState({ bounds: { x: 'a', y: 0, width: 900, height: 700 } })).toBeUndefined()
    expect(
      parseWindowState({ bounds: { x: Infinity, y: 0, width: 900, height: 700 } })
    ).toBeUndefined()
  })

  it('reads a missing maximized flag as not maximized', () => {
    expect(parseWindowState({ bounds: { x: 0, y: 25, width: 900, height: 700 } })?.maximized).toBe(
      false
    )
  })
})

describe('initialWindowBounds', () => {
  it('uses the default size when nothing was saved', () => {
    expect(initialWindowBounds(undefined, [SCREEN], FALLBACK, MINIMUM)).toEqual({
      bounds: FALLBACK,
      maximized: false
    })
  })

  it('restores saved bounds that fit on a connected display', () => {
    const saved = { bounds: { x: 1500, y: 100, width: 1000, height: 700 }, maximized: false }
    expect(initialWindowBounds(saved, [SCREEN, SECOND], FALLBACK, MINIMUM)).toEqual(saved)
  })

  it('tolerates a window snapped one pixel past the edge', () => {
    const saved = { bounds: { x: -1, y: 24, width: 1442, height: 877 }, maximized: false }
    expect(initialWindowBounds(saved, [SCREEN], FALLBACK, MINIMUM).bounds).toEqual(saved.bounds)
  })

  it('restores a window that spans two displays', () => {
    const saved = { bounds: { x: 1000, y: 100, width: 1000, height: 700 }, maximized: false }
    expect(initialWindowBounds(saved, [SCREEN, SECOND], FALLBACK, MINIMUM).bounds).toEqual(
      saved.bounds
    )
  })

  it('restores a Windows snapped window, whose invisible border sits 7 px past the edge', () => {
    const saved = { bounds: { x: -7, y: 25, width: 900, height: 882 }, maximized: false }
    expect(initialWindowBounds(saved, [SCREEN], FALLBACK, MINIMUM).bounds).toEqual(saved.bounds)
  })

  it('falls back when the title bar could not be reached: above the screen or barely on it', () => {
    const above = { bounds: { x: 100, y: -600, width: 1000, height: 700 }, maximized: false }
    const edge = { bounds: { x: 1400, y: 100, width: 1000, height: 700 }, maximized: false }
    expect(initialWindowBounds(above, [SCREEN], FALLBACK, MINIMUM).bounds).toEqual(FALLBACK)
    expect(initialWindowBounds(edge, [SCREEN], FALLBACK, MINIMUM).bounds).toEqual(FALLBACK)
  })

  it('falls back to the default size, keeping maximized, when the display is gone', () => {
    const saved = { bounds: { x: 1500, y: 100, width: 1000, height: 700 }, maximized: true }
    expect(initialWindowBounds(saved, [SCREEN], FALLBACK, MINIMUM)).toEqual({
      bounds: FALLBACK,
      maximized: true
    })
  })

  it('never restores below the minimum size', () => {
    const saved = { bounds: { x: 10, y: 40, width: 300, height: 200 }, maximized: false }
    expect(initialWindowBounds(saved, [SCREEN], FALLBACK, MINIMUM).bounds).toEqual({
      x: 10,
      y: 40,
      width: 800,
      height: 600
    })
  })
})

interface MemoryFs {
  fs: WindowStateFs
  files: Map<string, string>
  saved(): { version: number; bounds: Rect; maximized: boolean } | null
}

function memoryFs(initial?: string): MemoryFs {
  const files = new Map<string, string>()
  if (initial !== undefined) files.set(FILE, initial)
  const fs: WindowStateFs = {
    readFileSync: vi.fn((path: string) => {
      const text = files.get(path)
      if (text === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return text
    }),
    writeFileSync: vi.fn((path: string, data: string) => void files.set(path, data)),
    renameSync: vi.fn((from: string, to: string) => {
      files.set(to, files.get(from)!)
      files.delete(from)
    }),
    mkdirSync: vi.fn()
  }
  return { fs, files, saved: () => JSON.parse(files.get(FILE) ?? 'null') }
}

interface FakeWindow {
  window: TrackedWindow
  state: { bounds: Rect; maximized: boolean; minimized: boolean }
  emit(event: string): void
}

function fakeWindow(bounds: Rect): FakeWindow {
  const listeners = new Map<string, Array<() => void>>()
  const state = { bounds, maximized: false, minimized: false }
  const window: TrackedWindow = {
    on: (event, listener) => void listeners.set(event, [...(listeners.get(event) ?? []), listener]),
    getNormalBounds: () => state.bounds,
    isMaximized: () => state.maximized,
    isMinimized: () => state.minimized
  }
  const emit = (event: string): void => listeners.get(event)?.forEach((listener) => listener())
  return { window, state, emit }
}

describe('createWindowStateStore', () => {
  it('loads nothing from a missing or broken file, and warns only when broken', () => {
    const log = { warn: vi.fn() }
    expect(
      createWindowStateStore({ filePath: FILE, fs: memoryFs().fs, log }).load()
    ).toBeUndefined()
    expect(log.warn).not.toHaveBeenCalled()
    expect(
      createWindowStateStore({ filePath: FILE, fs: memoryFs('{nope').fs, log }).load()
    ).toBeUndefined()
    expect(log.warn).toHaveBeenCalledOnce()
  })

  it('saves the bounds once the window stops moving, through a temporary file', () => {
    vi.useFakeTimers()
    const memory = memoryFs()
    const store = createWindowStateStore({ filePath: FILE, fs: memory.fs, debounceMs: 500 })
    const { window, state, emit } = fakeWindow({ x: 0, y: 25, width: 1200, height: 800 })
    store.track(window)

    state.bounds = { x: 50, y: 60, width: 1000, height: 700 }
    emit('move')
    emit('resize')
    vi.advanceTimersByTime(499)
    expect(memory.fs.writeFileSync).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)

    expect(memory.fs.writeFileSync).toHaveBeenCalledOnce()
    expect(memory.fs.writeFileSync).toHaveBeenCalledWith(`${FILE}.tmp`, expect.any(String), 'utf8')
    expect(memory.saved()).toEqual({
      version: 1,
      bounds: { x: 50, y: 60, width: 1000, height: 700 },
      maximized: false
    })
  })

  it('saves at once when the window closes', () => {
    vi.useFakeTimers()
    const memory = memoryFs()
    const store = createWindowStateStore({ filePath: FILE, fs: memory.fs })
    const { window, state, emit } = fakeWindow({ x: 0, y: 25, width: 1200, height: 800 })
    store.track(window)

    state.maximized = true
    emit('maximize')
    emit('close')

    expect(memory.saved()).toMatchObject({ maximized: true })
    vi.runAllTimers()
    expect(memory.fs.writeFileSync).toHaveBeenCalledOnce()
  })

  it('keeps the last good state while the window is minimized', () => {
    vi.useFakeTimers()
    const memory = memoryFs()
    const store = createWindowStateStore({ filePath: FILE, fs: memory.fs })
    const { window, state, emit } = fakeWindow({ x: 0, y: 25, width: 1200, height: 800 })
    store.track(window)
    emit('move')
    vi.runAllTimers()

    // Windows reports minimized windows at -32000.
    state.minimized = true
    state.bounds = { x: -32000, y: -32000, width: 160, height: 28 }
    emit('move')
    emit('close')

    expect(memory.saved()?.bounds).toEqual({ x: 0, y: 25, width: 1200, height: 800 })
  })

  it('never throws when the write fails', () => {
    const memory = memoryFs()
    vi.mocked(memory.fs.writeFileSync).mockImplementation(() => {
      throw new Error('EACCES')
    })
    const log = { warn: vi.fn() }
    const store = createWindowStateStore({ filePath: FILE, fs: memory.fs, log })
    const { window, emit } = fakeWindow({ x: 0, y: 25, width: 1200, height: 800 })
    store.track(window)
    expect(() => emit('close')).not.toThrow()
    expect(log.warn).toHaveBeenCalledOnce()
  })
})
