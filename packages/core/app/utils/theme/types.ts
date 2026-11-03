// Vendored from nuxt/ui docs/app/utils/theme/engine/types.ts (MIT License,
// Copyright (c) 2023 Nuxt), https://github.com/nuxt/ui.
// Adapted: only the doc schema and the tables the CSS/config builders need;
// the studio pickers, palette parsing and tailwind colour lookups are gone.
// Pure module (no `#imports`): runs under plain node vitest.

export const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const

export type Shade = typeof SHADES[number]

export type ShadeStop = 'white' | Shade | 'black'

/** The stop closest to a value, where an off-ladder shade reference lands. */
export function nearestShade(value: number): Shade {
  return SHADES.reduce<Shade>((best, stop) => Math.abs(stop - value) < Math.abs(best - value) ? stop : best, SHADES[0])
}

export type ColorAlias = 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'

export interface ThemePalette {
  shades: Partial<Record<Shade, string>>
}

/**
 * A theme is a sparse document, only explicit overrides, everything absent
 * inherits Nuxt UI defaults.
 */
export interface ThemeDoc {
  version: 1
  /** L0, custom palettes, injected as `--color-{name}-{shade}` */
  palettes?: Record<string, ThemePalette>
  /** L1, alias → palette name (tailwind or a key of `palettes`) */
  colors?: Partial<Record<ColorAlias, string>>
  blackAsPrimary?: boolean
  /** L2, semantic `--ui-*` token overrides per mode */
  tokens?: {
    light?: Record<string, string>
    dark?: Record<string, string>
  }
  radius?: number
  /** Root font size in px (`html { font-size }`), scales every rem-based metric */
  fontSize?: number
  font?: {
    sans?: string
    /** Tailwind's other two stacks. `serif` doubles as the heading family. */
    serif?: string
    mono?: string
    /**
     * Sparse overrides for tailwind's weight steps (`font-medium` compiles to
     * `var(--font-weight-medium)`); normal also drives classless body text.
     */
    weights?: { normal?: number, medium?: number, semibold?: number, bold?: number }
    uppercase?: boolean
    italic?: boolean
    /** Tracking in em. */
    letterSpacing?: number
    /** Unitless line height (browser/tailwind default is 1.5). */
    lineHeight?: number
  }
  icons?: string
  /** Default variants and semantic token shades. */
  style?: StyleOptions
  /** L4, per-component overrides merged into `app.config ui.<component>` */
  components?: Record<string, Record<string, unknown>>
}

export const DEFAULT_COLORS: Record<ColorAlias, string> = {
  primary: 'green',
  secondary: 'blue',
  success: 'green',
  info: 'blue',
  warning: 'yellow',
  error: 'red',
  neutral: 'slate'
}

export const THEME_DEFAULTS = {
  radius: 0.25,
  fontSize: 16,
  font: 'Public Sans',
  icons: 'lucide'
} as const

/* ---------------------------------------------------------------- style -- */

export type DefaultVariant = 'default' | 'solid' | 'outline' | 'soft' | 'subtle' | 'ghost' | 'link' | 'none'
export type DefaultSize = 'default' | 'xs' | 'sm' | 'md' | 'lg' | 'xl'
export type DefaultColor = 'default' | 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error' | 'neutral'
export type VariantGroup = 'buttons' | 'panels' | 'inputs'

export interface StyleOptions {
  /**
   * Default variant/size/color, expanded into per-component `defaultVariants`
   * only where the component supports the value. `variant` is app-wide;
   * `variants`/`colors` refine per group and win where set.
   */
  defaults?: { variant?: DefaultVariant, size?: DefaultSize, variants?: Partial<Record<VariantGroup, DefaultVariant>>, colors?: Partial<Record<VariantGroup, DefaultColor>> }
  /** Semantic token → ramp shade, keys whitelisted in TOKEN_SHADE_TARGETS. */
  tokenShades?: Record<string, { light?: ShadeStop, dark?: ShadeStop }>
}

/** The whole input family shares input's variant vocabulary (they extend it via defu). */
const FIELD_VARIANTS = ['outline', 'soft', 'subtle', 'ghost', 'none']
const FIELD_COMPONENTS = ['input', 'select', 'textarea', 'selectMenu', 'inputMenu', 'inputNumber', 'inputTags', 'inputDate', 'inputTime', 'pinInput']

/** Which components support which default variant values. */
const VARIANT_SUPPORT: Record<string, string[]> = {
  button: ['solid', 'outline', 'soft', 'subtle', 'ghost', 'link'],
  badge: ['solid', 'outline', 'soft', 'subtle'],
  alert: ['solid', 'outline', 'soft', 'subtle'],
  card: ['solid', 'outline', 'soft', 'subtle'],
  empty: ['solid', 'outline', 'soft', 'subtle'],
  // fields have no solid variant, an unsupported value would silently unstyle them
  ...Object.fromEntries(FIELD_COMPONENTS.map(component => [component, FIELD_VARIANTS]))
}

/**
 * Components the app-wide Size default scales, exactly the xs–xl axis.
 * Components on other scales (avatar's 3xs–3xl, kbd's sm–lg) stay out.
 */
const SIZE_SUPPORT = [
  'button', 'badge', ...FIELD_COMPONENTS, 'inputRating',
  'tabs', 'checkbox', 'checkboxGroup', 'radioGroup', 'switch', 'slider', 'stepper',
  'calendar', 'colorPicker', 'fileUpload', 'formField', 'fieldGroup',
  'dropdownMenu', 'contextMenu', 'commandPalette', 'listbox'
]

/** Components with a color prop, the panels group has no color axis. */
const COLOR_SUPPORT = ['button', 'badge', ...FIELD_COMPONENTS]

/** Component groups behind the per-group default-variant selects. */
const VARIANT_GROUPS: Record<VariantGroup, string[]> = {
  buttons: ['button', 'badge'],
  panels: ['card', 'alert', 'empty'],
  inputs: FIELD_COMPONENTS
}

/** Color scale a token walks, neutral, or any semantic alias's ramp. */
type TokenRamp = 'neutral' | 'primary' | 'secondary' | 'success' | 'info' | 'warning' | 'error'

/** Semantic tokens a style may pin to a ramp shade, and the ramp each walks. */
const TOKEN_SHADE_TARGETS: Array<{ token: string, ramp: TokenRamp }> = [
  { token: '--ui-primary', ramp: 'primary' },
  { token: '--ui-secondary', ramp: 'secondary' },
  { token: '--ui-success', ramp: 'success' },
  { token: '--ui-info', ramp: 'info' },
  { token: '--ui-warning', ramp: 'warning' },
  { token: '--ui-error', ramp: 'error' },
  { token: '--ui-bg', ramp: 'neutral' },
  { token: '--ui-bg-muted', ramp: 'neutral' },
  { token: '--ui-bg-elevated', ramp: 'neutral' },
  { token: '--ui-bg-accented', ramp: 'neutral' },
  { token: '--ui-bg-inverted', ramp: 'neutral' },
  { token: '--ui-text-dimmed', ramp: 'neutral' },
  { token: '--ui-text-muted', ramp: 'neutral' },
  { token: '--ui-text-toned', ramp: 'neutral' },
  { token: '--ui-text', ramp: 'neutral' },
  { token: '--ui-text-highlighted', ramp: 'neutral' },
  { token: '--ui-text-inverted', ramp: 'neutral' },
  { token: '--ui-border', ramp: 'neutral' },
  { token: '--ui-border-muted', ramp: 'neutral' },
  { token: '--ui-border-accented', ramp: 'neutral' },
  { token: '--ui-border-inverted', ramp: 'neutral' }
]

/**
 * A ramp shade reference, or the literal for white/black. Only the 11 standard
 * stops have a `--ui-color-*` indirection, so an in-between stop snaps onto
 * the ladder rather than emitting a variable nothing defines.
 */
function shadeRef(ramp: string, stop: ShadeStop | number): string {
  if (stop === 'white' || stop === 'black') return stop
  return `var(--ui-color-${ramp}-${nearestShade(stop)})`
}

/** The `ui.<component>` override shape the presets speak. */
type ComponentFragment = {
  slots?: Record<string, string>
  compoundVariants?: Array<Record<string, unknown>>
  defaultVariants?: Record<string, string>
}

type Fragments = Record<string, ComponentFragment>

/** Semantic token shades, the only CSS variables a style still emits. */
export function styleTokens(style: StyleOptions): { light: Record<string, string>, dark: Record<string, string> } {
  const light: Record<string, string> = {}
  const dark: Record<string, string> = {}

  for (const [token, shade] of Object.entries(style.tokenShades || {})) {
    const target = TOKEN_SHADE_TARGETS.find(target => target.token === token)
    if (target) {
      if (shade.light !== undefined) light[token] = shadeRef(target.ramp, shade.light)
      if (shade.dark !== undefined) dark[token] = shadeRef(target.ramp, shade.dark)
    }
  }

  return { light, dark }
}

/** Expand default variant/size/color choices into `ui.<component>` overrides. */
export function styleComponents(style: StyleOptions): Fragments {
  // App-wide defaults, only where the component supports the chosen value.
  const defaults: Fragments = {}
  const variant = style.defaults?.variant
  if (variant && variant !== 'default') {
    for (const [component, supported] of Object.entries(VARIANT_SUPPORT)) {
      if (supported.includes(variant)) {
        defaults[component] = { defaultVariants: { variant } }
      }
    }
  }
  // group refinements replace the app-wide value for the components they cover
  for (const [group, components] of Object.entries(VARIANT_GROUPS)) {
    const groupVariant = style.defaults?.variants?.[group as VariantGroup]
    if (groupVariant && groupVariant !== 'default') {
      for (const component of components) {
        if (VARIANT_SUPPORT[component]?.includes(groupVariant)) {
          defaults[component] = {
            ...defaults[component],
            defaultVariants: { ...defaults[component]?.defaultVariants, variant: groupVariant }
          }
        }
      }
    }
  }

  // Per-group default colors, only on components with a color axis.
  for (const [group, components] of Object.entries(VARIANT_GROUPS)) {
    const groupColor = style.defaults?.colors?.[group as VariantGroup]
    if (groupColor && groupColor !== 'default') {
      for (const component of components) {
        if (COLOR_SUPPORT.includes(component)) {
          defaults[component] = {
            ...defaults[component],
            defaultVariants: { ...defaults[component]?.defaultVariants, color: groupColor }
          }
        }
      }
    }
  }

  const size = style.defaults?.size
  if (size && size !== 'default') {
    for (const component of SIZE_SUPPORT) {
      defaults[component] = {
        ...defaults[component],
        defaultVariants: { ...defaults[component]?.defaultVariants, size }
      }
    }
  }

  return defaults
}

type Overrides = Record<string, unknown>

function isPlainObject(value: unknown): value is Overrides {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Merge two `ui.<component>` override fragments so both take effect: slot
 * class strings concatenate (extra last, winning the tailwind-merge),
 * compoundVariants append in the same order. A spread would silently drop
 * whichever side loses.
 */
export function mergeComponentOverrides(base: Overrides | undefined, extra: Overrides | undefined): Overrides | undefined {
  if (!base || !Object.keys(base).length) return extra
  if (!extra || !Object.keys(extra).length) return base

  const result: Overrides = {}
  for (const key of new Set([...Object.keys(base), ...Object.keys(extra)])) {
    const a = base[key]
    const b = extra[key]
    if (a === undefined) {
      result[key] = b
    } else if (b === undefined) {
      result[key] = a
    } else if (key === 'compoundVariants' && Array.isArray(a) && Array.isArray(b)) {
      result[key] = [...a, ...b]
    } else if (key === 'defaultVariants' && isPlainObject(a) && isPlainObject(b)) {
      // variant NAMES, not class strings, later value replaces per key
      result[key] = { ...a, ...b }
    } else if (typeof a === 'string' && typeof b === 'string') {
      result[key] = `${a} ${b}`
    } else if (isPlainObject(a) && isPlainObject(b)) {
      result[key] = mergeComponentOverrides(a, b)
    } else {
      result[key] = b
    }
  }
  return result
}

/** Merge two whole `ui` records component-wise. */
export function mergeUi(base: Record<string, Overrides> | undefined, extra: Record<string, Overrides> | undefined): Record<string, Overrides> {
  const result: Record<string, Overrides> = {}
  for (const key of new Set([...Object.keys(base || {}), ...Object.keys(extra || {})])) {
    const merged = mergeComponentOverrides(base?.[key], extra?.[key])
    if (merged && Object.keys(merged).length) result[key] = merged
  }
  return result
}

/* ------------------------------------------------------ library defaults -- */

/**
 * The semantic token defaults as @nuxt/ui ships them (src/runtime/index.css,
 * plus the --ui-<alias> tokens its colors plugin generates).
 */
export const LIBRARY_TOKEN_DEFAULTS = {
  light: {
    '--ui-primary': 'var(--ui-color-primary-500)',
    '--ui-secondary': 'var(--ui-color-secondary-500)',
    '--ui-success': 'var(--ui-color-success-500)',
    '--ui-info': 'var(--ui-color-info-500)',
    '--ui-warning': 'var(--ui-color-warning-500)',
    '--ui-error': 'var(--ui-color-error-500)',
    '--ui-text-dimmed': 'var(--ui-color-neutral-400)',
    '--ui-text-muted': 'var(--ui-color-neutral-500)',
    '--ui-text-toned': 'var(--ui-color-neutral-600)',
    '--ui-text': 'var(--ui-color-neutral-700)',
    '--ui-text-highlighted': 'var(--ui-color-neutral-900)',
    '--ui-text-inverted': 'white',
    '--ui-bg': 'white',
    '--ui-bg-muted': 'var(--ui-color-neutral-50)',
    '--ui-bg-elevated': 'var(--ui-color-neutral-100)',
    '--ui-bg-accented': 'var(--ui-color-neutral-200)',
    '--ui-bg-inverted': 'var(--ui-color-neutral-900)',
    '--ui-border': 'var(--ui-color-neutral-200)',
    '--ui-border-muted': 'var(--ui-color-neutral-200)',
    '--ui-border-accented': 'var(--ui-color-neutral-300)',
    '--ui-border-inverted': 'var(--ui-color-neutral-900)'
  },
  dark: {
    '--ui-primary': 'var(--ui-color-primary-400)',
    '--ui-secondary': 'var(--ui-color-secondary-400)',
    '--ui-success': 'var(--ui-color-success-400)',
    '--ui-info': 'var(--ui-color-info-400)',
    '--ui-warning': 'var(--ui-color-warning-400)',
    '--ui-error': 'var(--ui-color-error-400)',
    '--ui-text-dimmed': 'var(--ui-color-neutral-500)',
    '--ui-text-muted': 'var(--ui-color-neutral-400)',
    '--ui-text-toned': 'var(--ui-color-neutral-300)',
    '--ui-text': 'var(--ui-color-neutral-200)',
    '--ui-text-highlighted': 'white',
    '--ui-text-inverted': 'var(--ui-color-neutral-900)',
    '--ui-bg': 'var(--ui-color-neutral-900)',
    '--ui-bg-muted': 'var(--ui-color-neutral-800)',
    '--ui-bg-elevated': 'var(--ui-color-neutral-800)',
    '--ui-bg-accented': 'var(--ui-color-neutral-700)',
    '--ui-bg-inverted': 'white',
    '--ui-border': 'var(--ui-color-neutral-800)',
    '--ui-border-muted': 'var(--ui-color-neutral-700)',
    '--ui-border-accented': 'var(--ui-color-neutral-700)',
    '--ui-border-inverted': 'white'
  }
} as const
