import { dirname } from 'node:path'

export const COLOR_MODES = ['light', 'dark', 'system'] as const

/**
 * The framework's theme presets, mirrored by hand from `THEME_IDS` in
 * packages/core/app/utils/theme (Electron does not depend on core); both test files pin
 * the same list.
 */
export const THEME_IDS = [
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
] as const

export type ColorModePreference = (typeof COLOR_MODES)[number]
export type ThemeId = (typeof THEME_IDS)[number]

export interface Appearance {
  colorMode: ColorModePreference
  theme: ThemeId
}

export const DEFAULT_APPEARANCE: Appearance = {
  colorMode: 'system',
  theme: 'default'
}

const FILE_VERSION = 1

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
}

function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
}

/**
 * Lenient: keeps valid fields, defaults the rest, drops unknown keys. Never throws.
 * A file saved before themes (`primary`/`neutral`, no `theme`) loads as the Default theme.
 */
export function parseAppearance(raw: unknown): Appearance {
  if (!isPlainObject(raw)) return { ...DEFAULT_APPEARANCE }
  return {
    colorMode: isOneOf(COLOR_MODES, raw.colorMode) ? raw.colorMode : DEFAULT_APPEARANCE.colorMode,
    theme: isOneOf(THEME_IDS, raw.theme) ? raw.theme : DEFAULT_APPEARANCE.theme
  }
}

export type AppearanceValidation = { ok: true; value: Appearance } | { ok: false }

/** Strict: every field must be valid; nothing is coerced. Extra keys are ignored. */
export function validateAppearance(raw: unknown): AppearanceValidation {
  if (
    !isPlainObject(raw) ||
    !isOneOf(COLOR_MODES, raw.colorMode) ||
    !isOneOf(THEME_IDS, raw.theme)
  ) {
    return { ok: false }
  }
  return { ok: true, value: { colorMode: raw.colorMode, theme: raw.theme } }
}

export interface AppearanceFs {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>
  rename(from: string, to: string): Promise<void>
  mkdir(path: string, options: { recursive: true }): Promise<unknown>
}

export interface AppearanceStore {
  load(): Promise<Appearance>
  save(input: unknown): Promise<Appearance>
}

export interface AppearanceStoreOptions {
  filePath: string
  fs: AppearanceFs
  log?: { warn(...args: unknown[]): void }
}

export function createAppearanceStore({
  filePath,
  fs,
  log = console
}: AppearanceStoreOptions): AppearanceStore {
  const tmpPath = `${filePath}.tmp`
  let queue: Promise<unknown> = Promise.resolve()

  async function load(): Promise<Appearance> {
    let text: string
    try {
      text = await fs.readFile(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') {
        log.warn('[appearance] could not read the stored preferences, using defaults', error)
      }
      return { ...DEFAULT_APPEARANCE }
    }
    try {
      return parseAppearance(JSON.parse(text))
    } catch (error) {
      log.warn('[appearance] stored preferences are not valid JSON, using defaults', error)
      return { ...DEFAULT_APPEARANCE }
    }
  }

  async function write(value: Appearance): Promise<Appearance> {
    await fs.mkdir(dirname(filePath), { recursive: true })
    await fs.writeFile(tmpPath, JSON.stringify({ version: FILE_VERSION, ...value }), 'utf8')
    await fs.rename(tmpPath, filePath)
    return value
  }

  function save(input: unknown): Promise<Appearance> {
    const result = validateAppearance(input)
    if (!result.ok) return Promise.reject(new Error('Invalid appearance'))
    const run = queue.then(() => write(result.value))
    queue = run.catch(() => undefined)
    return run
  }

  return { load, save }
}
