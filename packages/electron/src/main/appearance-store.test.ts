import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_APPEARANCE,
  THEME_IDS,
  createAppearanceStore,
  parseAppearance,
  validateAppearance,
  type AppearanceFs
} from './appearance-store'

const FILE = '/data/appearance.json'
const TMP = '/data/appearance.json.tmp'

interface FakeFsOptions {
  files?: Record<string, string>
  readError?: Error
  writeError?: Error
  renameError?: Error
  writeDelays?: number[]
}

function createFakeFs(options: FakeFsOptions = {}): {
  fs: AppearanceFs
  files: Map<string, string>
  calls: string[]
} {
  const files = new Map<string, string>(Object.entries(options.files ?? {}))
  const calls: string[] = []
  const delays = [...(options.writeDelays ?? [])]
  const fs: AppearanceFs = {
    async readFile(path) {
      calls.push(`readFile:${path}`)
      if (options.readError) throw options.readError
      const content = files.get(path)
      if (content === undefined) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      }
      return content
    },
    async writeFile(path, data) {
      calls.push(`writeFile:${path}`)
      const delay = delays.shift() ?? 0
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
      if (options.writeError) throw options.writeError
      files.set(path, data)
    },
    async rename(from, to) {
      calls.push(`rename:${from}->${to}`)
      if (options.renameError) throw options.renameError
      const content = files.get(from)
      if (content === undefined) throw new Error('rename source missing')
      files.delete(from)
      files.set(to, content)
    },
    async mkdir(path, opts) {
      calls.push(`mkdir:${path}:${JSON.stringify(opts)}`)
    }
  }
  return { fs, files, calls }
}

const valid = { colorMode: 'dark', theme: 'parchment' } as const

describe('appearance model', () => {
  it('defaults to system / the Default theme', () => {
    expect(DEFAULT_APPEARANCE).toEqual({ colorMode: 'system', theme: 'default' })
  })

  it('pins the 12 theme ids (mirrored from packages/core/app/utils/theme)', () => {
    expect([...THEME_IDS]).toEqual([
      'default',
      'mono',
      'cobalt',
      'sky',
      'mint',
      'iris',
      'crimson',
      'coral',
      'sunset',
      'carbon',
      'bubblegum',
      'parchment'
    ])
  })
})

describe('parseAppearance (lenient)', () => {
  it('keeps a valid object unchanged', () => {
    expect(parseAppearance(valid)).toEqual(valid)
  })

  it('drops unknown extra keys', () => {
    const parsed = parseAppearance({ ...valid, x: 1 })
    expect(parsed).toEqual(valid)
    expect(Object.keys(parsed).sort()).toEqual(['colorMode', 'theme'])
  })

  it.each([[[]], ['text'], [null], [42], [undefined]])(
    'returns defaults for non-object root %j',
    (raw) => {
      expect(parseAppearance(raw)).toEqual(DEFAULT_APPEARANCE)
    }
  )

  it('keeps valid fields and defaults invalid ones', () => {
    expect(parseAppearance({ colorMode: 'dark', theme: 'bogus' })).toEqual({
      colorMode: 'dark',
      theme: 'default'
    })
    expect(parseAppearance({ colorMode: 'bogus', theme: 'mint' })).toEqual({
      colorMode: 'system',
      theme: 'mint'
    })
  })

  it('defaults missing fields', () => {
    expect(parseAppearance({ theme: 'coral' })).toEqual({ colorMode: 'system', theme: 'coral' })
  })

  it('reads an earlier primary/neutral file as the Default theme, keeping its colour mode', () => {
    expect(
      parseAppearance({ version: 1, colorMode: 'dark', primary: 'rose', neutral: 'zinc' })
    ).toEqual({
      colorMode: 'dark',
      theme: 'default'
    })
  })

  it('treats an unknown version as the current shape', () => {
    expect(parseAppearance({ version: 99, ...valid })).toEqual(valid)
  })
})

describe('validateAppearance (strict)', () => {
  it('accepts a valid object and ignores extra keys in the output', () => {
    expect(validateAppearance(valid)).toEqual({ ok: true, value: valid })
    const withExtra = validateAppearance({ ...valid, x: 'y' })
    expect(withExtra).toEqual({ ok: true, value: valid })
  })

  it.each([
    ['bad colorMode', { ...valid, colorMode: 'purple' }],
    ['bad theme', { ...valid, theme: 'not-a-theme' }],
    ['the earlier primary/neutral shape', { colorMode: 'dark', primary: 'rose', neutral: 'zinc' }],
    ['null', null],
    ['string', 'dark'],
    ['array', [valid]],
    ['missing colorMode', { theme: 'mint' }],
    ['missing theme', { colorMode: 'dark' }]
  ])('rejects %s without coercion', (_label, raw) => {
    expect(validateAppearance(raw)).toEqual({ ok: false })
  })
})

describe('createAppearanceStore.load', () => {
  it('returns defaults silently when the file is missing', async () => {
    const { fs } = createFakeFs()
    const log = { warn: vi.fn() }
    const store = createAppearanceStore({ filePath: FILE, fs, log })
    expect(await store.load()).toEqual(DEFAULT_APPEARANCE)
    expect(log.warn).not.toHaveBeenCalled()
  })

  it('returns defaults and warns on other fs errors', async () => {
    const { fs } = createFakeFs({
      readError: Object.assign(new Error('EACCES'), { code: 'EACCES' })
    })
    const log = { warn: vi.fn() }
    const store = createAppearanceStore({ filePath: FILE, fs, log })
    expect(await store.load()).toEqual(DEFAULT_APPEARANCE)
    expect(log.warn).toHaveBeenCalledTimes(1)
  })

  it('returns defaults and warns on malformed JSON', async () => {
    const { fs } = createFakeFs({ files: { [FILE]: '{not json' } })
    const log = { warn: vi.fn() }
    const store = createAppearanceStore({ filePath: FILE, fs, log })
    expect(await store.load()).toEqual(DEFAULT_APPEARANCE)
    expect(log.warn).toHaveBeenCalledTimes(1)
  })

  it('applies lenient parsing to the stored file and never writes', async () => {
    const { fs, calls } = createFakeFs({
      files: {
        [FILE]: JSON.stringify({ version: 1, colorMode: 'dark', theme: 'bogus' })
      }
    })
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    expect(await store.load()).toEqual({ colorMode: 'dark', theme: 'default' })
    expect(calls.some((c) => c.startsWith('writeFile') || c.startsWith('rename'))).toBe(false)
  })

  it('loads a file saved before themes as the Default theme, keeping its colour mode', async () => {
    const { fs, calls } = createFakeFs({
      files: {
        [FILE]: JSON.stringify({ version: 1, colorMode: 'light', primary: 'rose', neutral: 'zinc' })
      }
    })
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    expect(await store.load()).toEqual({ colorMode: 'light', theme: 'default' })
    expect(calls.some((c) => c.startsWith('writeFile') || c.startsWith('rename'))).toBe(false)
  })

  it('returns defaults for a non-object root', async () => {
    const { fs } = createFakeFs({ files: { [FILE]: '["dark"]' } })
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    expect(await store.load()).toEqual(DEFAULT_APPEARANCE)
  })
})

describe('createAppearanceStore.save', () => {
  it('writes a tmp file then renames it into place with versioned content', async () => {
    const { fs, files, calls } = createFakeFs()
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    const saved = await store.save({ ...valid, x: 1 })
    expect(saved).toEqual(valid)
    expect(calls).toEqual([
      'mkdir:/data:{"recursive":true}',
      `writeFile:${TMP}`,
      `rename:${TMP}->${FILE}`
    ])
    expect(JSON.parse(files.get(FILE) ?? '')).toEqual({ version: 1, ...valid })
    expect(files.has(TMP)).toBe(false)
  })

  it('overwrites a corrupt file with valid content', async () => {
    const { fs, files } = createFakeFs({ files: { [FILE]: '{not json' } })
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    expect(await store.load()).toEqual(DEFAULT_APPEARANCE)
    await store.save(valid)
    expect(JSON.parse(files.get(FILE) ?? '')).toEqual({ version: 1, ...valid })
    expect(await store.load()).toEqual(valid)
  })

  it.each([
    ['bad colorMode', { ...valid, colorMode: 'purple' }],
    ['bad theme', { ...valid, theme: 'nope' }],
    ['the earlier primary/neutral shape', { colorMode: 'dark', primary: 'rose', neutral: 'zinc' }],
    ['null', null],
    ['string', 'dark'],
    ['array', [valid]],
    ['missing field', { colorMode: 'dark' }]
  ])('rejects invalid input (%s) without touching the fs', async (_label, raw) => {
    const { fs, calls } = createFakeFs()
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    await expect(store.save(raw)).rejects.toThrow('Invalid appearance')
    expect(calls).toEqual([])
  })

  it('serializes concurrent saves so the last call wins without interleaving', async () => {
    const { fs, files, calls } = createFakeFs({ writeDelays: [30, 0] })
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    const first = { colorMode: 'light', theme: 'coral' }
    const second = { colorMode: 'dark', theme: 'sky' }
    await Promise.all([store.save(first), store.save(second)])
    expect(JSON.parse(files.get(FILE) ?? '')).toEqual({ version: 1, ...second })
    const writes = calls.filter((c) => c.startsWith('writeFile') || c.startsWith('rename'))
    expect(writes).toEqual([
      `writeFile:${TMP}`,
      `rename:${TMP}->${FILE}`,
      `writeFile:${TMP}`,
      `rename:${TMP}->${FILE}`
    ])
  })

  it('keeps the previous file intact when writeFile fails and skips rename', async () => {
    const previous = JSON.stringify({ version: 1, ...valid })
    const { fs, files, calls } = createFakeFs({
      files: { [FILE]: previous },
      writeError: new Error('ENOSPC')
    })
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    await expect(store.save({ colorMode: 'light', theme: 'crimson' })).rejects.toThrow('ENOSPC')
    expect(calls.some((c) => c.startsWith('rename'))).toBe(false)
    expect(files.get(FILE)).toBe(previous)
    expect(await store.load()).toEqual(valid)
  })

  it('keeps the previous file intact when rename fails', async () => {
    const previous = JSON.stringify({ version: 1, ...valid })
    const { fs, files } = createFakeFs({
      files: { [FILE]: previous },
      renameError: new Error('EXDEV')
    })
    const store = createAppearanceStore({ filePath: FILE, fs, log: { warn: vi.fn() } })
    await expect(store.save({ colorMode: 'light', theme: 'crimson' })).rejects.toThrow('EXDEV')
    expect(files.get(FILE)).toBe(previous)
    expect(await store.load()).toEqual(valid)
  })

  it('does not let a failed save break later saves', async () => {
    const { fs, files } = createFakeFs()
    let failNext = true
    const flaky: AppearanceFs = {
      ...fs,
      async writeFile(path, data, enc) {
        if (failNext) {
          failNext = false
          throw new Error('transient')
        }
        return fs.writeFile(path, data, enc)
      }
    }
    const store = createAppearanceStore({ filePath: FILE, fs: flaky, log: { warn: vi.fn() } })
    const results = await Promise.allSettled([store.save(valid), store.save(valid)])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled'])
    expect(JSON.parse(files.get(FILE) ?? '')).toEqual({ version: 1, ...valid })
  })
})
