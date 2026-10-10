import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_APPEARANCE, type Appearance } from './appearance'
import {
  APPEARANCE_LOAD_TIMEOUT_MS,
  APPEARANCE_STORAGE_KEY,
  createDesktopPersistence,
  createLocalStoragePersistence,
  loadWithTimeout,
  safeStorage,
  selectPersistence,
  type AppearancePersistence
} from './appearance-persistence'

const stored: Appearance = { colorMode: 'dark', primary: 'emerald', neutral: 'zinc' }
const other: Appearance = { colorMode: 'light', primary: 'rose', neutral: 'stone' }

function createFakeDesktop(initial: Appearance = stored) {
  let current = initial
  return {
    getAppearance: vi.fn(async () => current),
    setAppearance: vi.fn(async (prefs: Appearance) => {
      current = prefs
      return prefs
    })
  }
}

function createFakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      data.set(key, value)
    })
  }
}

describe('constants', () => {
  it('uses the documented storage key', () => {
    expect(APPEARANCE_STORAGE_KEY).toBe('nuxt-desktop:appearance')
  })

  it('bounds the startup wait to 1500 ms', () => {
    expect(APPEARANCE_LOAD_TIMEOUT_MS).toBe(1500)
  })
})

describe('selectPersistence', () => {
  it('picks the desktop adapter when the appearance API exists', async () => {
    const desktop = createFakeDesktop()
    const storage = createFakeStorage()
    const persistence = selectPersistence({ desktop, storage })
    expect(await persistence.load()).toEqual(stored)
    expect(desktop.getAppearance).toHaveBeenCalledTimes(1)
    expect(storage.getItem).not.toHaveBeenCalled()
  })

  it('falls back to localStorage when desktop is undefined', async () => {
    const storage = createFakeStorage({ [APPEARANCE_STORAGE_KEY]: JSON.stringify(stored) })
    const persistence = selectPersistence({ desktop: undefined, storage })
    expect(await persistence.load()).toEqual(stored)
    expect(storage.getItem).toHaveBeenCalledWith(APPEARANCE_STORAGE_KEY)
  })

  it.each([
    ['getAppearance', { setAppearance: async (p: Appearance) => p }],
    ['setAppearance', { getAppearance: async () => stored }]
  ])('falls back to localStorage when desktop lacks %s', async (_missing, partial) => {
    const storage = createFakeStorage({ [APPEARANCE_STORAGE_KEY]: JSON.stringify(other) })
    const persistence = selectPersistence({ desktop: partial as never, storage })
    expect(await persistence.load()).toEqual(other)
  })

  it('detects the capability at call time', async () => {
    const storage = createFakeStorage({ [APPEARANCE_STORAGE_KEY]: JSON.stringify(other) })
    const first = selectPersistence({ desktop: undefined, storage })
    const desktop = createFakeDesktop()
    const second = selectPersistence({ desktop, storage })
    expect(await first.load()).toEqual(other)
    expect(await second.load()).toEqual(stored)
  })
})

describe('desktop adapter', () => {
  it('delegates load to getAppearance', async () => {
    const desktop = createFakeDesktop()
    expect(await createDesktopPersistence(desktop).load()).toEqual(stored)
    expect(desktop.getAppearance).toHaveBeenCalledTimes(1)
  })

  it('delegates save to setAppearance and returns the persisted value', async () => {
    const desktop = createFakeDesktop()
    const persistence = createDesktopPersistence(desktop)
    expect(await persistence.save(other)).toEqual(other)
    expect(desktop.setAppearance).toHaveBeenCalledWith(other)
    expect(await persistence.load()).toEqual(other)
  })

  it('propagates a save rejection', async () => {
    const desktop = createFakeDesktop()
    desktop.setAppearance.mockRejectedValueOnce(new Error('disk full'))
    await expect(createDesktopPersistence(desktop).save(other)).rejects.toThrow('disk full')
  })

  it('never touches localStorage when selected', async () => {
    const storage = createFakeStorage()
    const persistence = selectPersistence({ desktop: createFakeDesktop(), storage })
    await persistence.load()
    await persistence.save(other)
    expect(storage.setItem).not.toHaveBeenCalled()
    expect(storage.getItem).not.toHaveBeenCalled()
  })
})

describe('localStorage adapter', () => {
  it('round-trips save and load through the documented key', async () => {
    const storage = createFakeStorage()
    const persistence = createLocalStoragePersistence(storage)
    expect(await persistence.save(other)).toEqual(other)
    expect(JSON.parse(storage.data.get('nuxt-desktop:appearance') ?? '')).toEqual(other)
    expect(await persistence.load()).toEqual(other)
  })

  it('returns defaults when the key is missing', async () => {
    const persistence = createLocalStoragePersistence(createFakeStorage())
    expect(await persistence.load()).toEqual(DEFAULT_APPEARANCE)
  })

  it('returns defaults for invalid JSON', async () => {
    const storage = createFakeStorage({ [APPEARANCE_STORAGE_KEY]: '{not json' })
    expect(await createLocalStoragePersistence(storage).load()).toEqual(DEFAULT_APPEARANCE)
  })

  it('returns defaults for a non-object root', async () => {
    const storage = createFakeStorage({ [APPEARANCE_STORAGE_KEY]: '["dark"]' })
    expect(await createLocalStoragePersistence(storage).load()).toEqual(DEFAULT_APPEARANCE)
  })

  it('keeps valid fields and defaults invalid ones', async () => {
    const storage = createFakeStorage({
      [APPEARANCE_STORAGE_KEY]: JSON.stringify({ colorMode: 'dark', primary: 'bogus', neutral: 'zinc' })
    })
    expect(await createLocalStoragePersistence(storage).load()).toEqual({
      colorMode: 'dark',
      primary: 'green',
      neutral: 'zinc'
    })
  })

  it('supports a custom key', async () => {
    const storage = createFakeStorage()
    await createLocalStoragePersistence(storage, 'custom').save(other)
    expect(storage.data.has('custom')).toBe(true)
    expect(storage.data.has(APPEARANCE_STORAGE_KEY)).toBe(false)
  })
})

describe('localStorage unavailable', () => {
  const throwing = {
    getItem: vi.fn(() => {
      throw new Error('SecurityError')
    }),
    setItem: vi.fn(() => {
      throw new Error('QuotaExceededError')
    })
  }

  it('loads defaults when getItem throws', async () => {
    expect(await createLocalStoragePersistence(throwing).load()).toEqual(DEFAULT_APPEARANCE)
  })

  it('save resolves with the in-memory value when setItem throws', async () => {
    expect(await createLocalStoragePersistence(throwing).save(other)).toEqual(other)
    expect(throwing.setItem).toHaveBeenCalled()
  })

  it('behaves the same when no storage object exists at all', async () => {
    const persistence = createLocalStoragePersistence(undefined)
    expect(await persistence.load()).toEqual(DEFAULT_APPEARANCE)
    expect(await persistence.save(other)).toEqual(other)
  })

  it('safeStorage returns undefined when accessing storage itself throws', async () => {
    const storage = safeStorage(() => {
      throw new Error('SecurityError')
    })
    expect(storage).toBeUndefined()
    expect(await selectPersistence({ desktop: undefined, storage }).load()).toEqual(DEFAULT_APPEARANCE)
  })

  it('safeStorage returns the storage when it is accessible', () => {
    const storage = { getItem: vi.fn(), setItem: vi.fn() }
    expect(safeStorage(() => storage)).toBe(storage)
  })
})

describe('loadWithTimeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function persistenceOf(load: () => Promise<Appearance>): AppearancePersistence {
    return { load, save: async p => p }
  }

  it('resolves with stored prefs when load resolves in time', async () => {
    vi.useFakeTimers()
    const result = loadWithTimeout(persistenceOf(async () => stored), 1000, DEFAULT_APPEARANCE)
    await expect(result).resolves.toEqual(stored)
  })

  it('resolves with defaults after the timeout when load never resolves', async () => {
    vi.useFakeTimers()
    const result = loadWithTimeout(persistenceOf(() => new Promise(() => {})), 1000, DEFAULT_APPEARANCE)
    await vi.advanceTimersByTimeAsync(999)
    let settled = false
    void result.then(() => {
      settled = true
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toEqual(DEFAULT_APPEARANCE)
  })

  it('resolves with defaults when load rejects, without waiting for the timeout', async () => {
    vi.useFakeTimers()
    const result = loadWithTimeout(
      persistenceOf(async () => {
        throw new Error('ipc failed')
      }),
      1000,
      DEFAULT_APPEARANCE
    )
    await expect(result).resolves.toEqual(DEFAULT_APPEARANCE)
  })

  it('ignores a late resolution after the timeout', async () => {
    vi.useFakeTimers()
    let resolveLoad: (value: Appearance) => void = () => {}
    const pending = new Promise<Appearance>((resolve) => {
      resolveLoad = resolve
    })
    const result = loadWithTimeout(persistenceOf(() => pending), 1000, DEFAULT_APPEARANCE)
    await vi.advanceTimersByTimeAsync(1000)
    resolveLoad(stored)
    await expect(result).resolves.toEqual(DEFAULT_APPEARANCE)
  })

  it('returns a copy of the defaults, not the shared object', async () => {
    vi.useFakeTimers()
    const result = loadWithTimeout(persistenceOf(() => new Promise(() => {})), 10, DEFAULT_APPEARANCE)
    await vi.advanceTimersByTimeAsync(10)
    expect(await result).not.toBe(DEFAULT_APPEARANCE)
  })
})
