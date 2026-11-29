// The models and effort levels the user picks from, their channels, and what a pick turns into
// for the SDK. Ported from cclient's `src/main/models.js` and the renderer's
// `chat/modelSettings.js`. Shared by the main module and the chat page, so it imports only
// types from the SDK and nothing from Nuxt, Node or Electron.
import type { EffortLevel, ModelInfo, Options } from '@anthropic-ai/claude-agent-sdk'

export type { EffortLevel } from '@anthropic-ai/claude-agent-sdk'

export const MODEL_CHANNELS = {
  /** Answers the `ModelEntry` list the SDK offers. */
  list: 'plugin:ai-chat:models',
  /** Answers the saved `ModelSettings`, kept to what the list still offers. */
  settings: 'plugin:ai-chat:model-settings',
  /** Saves the `ModelSettings` it is given (only listed values); answers them. */
  setSettings: 'plugin:ai-chat:set-model-settings'
} as const

/** A model as the picker shows it and the channels check against. */
export interface ModelEntry {
  value: string
  name: string
  description: string
  /** The effort levels the model takes; empty when it takes none. */
  efforts: EffortLevel[]
  adaptiveThinking: boolean
}

/** The user's pick. A `null` effort lets the model decide (no effort is sent). */
export interface ModelSettings {
  model: string | null
  effort: EffortLevel | null
}

/** What a pick adds to the SDK's query options. */
export type ModelOptions = Pick<Options, 'model' | 'effort' | 'thinking'>

export const EFFORT_LABELS: Record<EffortLevel, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra High',
  max: 'Max'
}

const ADAPTIVE_THINKING = { type: 'adaptive', display: 'summarized' } as const

/**
 * The pick when the user made none (or theirs is no longer listed): Haiku 5.5, through the
 * CLI's `haiku` alias, at medium effort. The CLI's own default is its costliest model.
 */
export const DEFAULT_PICK = { model: 'haiku', effort: 'medium' } as const satisfies ModelSettings

/** The default pick's query options, for a run with no model listing (`ask`, a send with no pick). */
export const DEFAULT_MODEL_OPTIONS: ModelOptions = {
  ...DEFAULT_PICK,
  thinking: ADAPTIVE_THINKING
}

/** The default pick as `models` offers it; `undefined` when it does not list it. */
function listedDefault(models: ModelEntry[]): { entry: ModelEntry; effort?: EffortLevel } | undefined {
  const entry = models.find((model) => model.value === DEFAULT_PICK.model)
  if (!entry) return undefined
  return { entry, effort: entry.efforts.find((level) => level === DEFAULT_PICK.effort) }
}

/** Reduces the SDK's `ModelInfo` list to what the picker shows and the channels check. */
export function toModelList(sdkModels: ModelInfo[]): ModelEntry[] {
  return sdkModels.map((model) => ({
    value: model.value,
    name: model.displayName,
    description: model.description,
    efforts: [...(model.supportedEffortLevels ?? [])],
    adaptiveThinking: Boolean(model.supportsAdaptiveThinking)
  }))
}

/** The `model` and `effort` of `value` when it is an object, unchecked. */
const pickOf = (value: unknown): { model?: unknown; effort?: unknown } =>
  typeof value === 'object' && value !== null ? value : {}

/**
 * Query options for a pick. Only listed models and their listed effort levels pass; anything
 * else falls back to the default pick when listed, else the CLI's default model (the first entry).
 */
export function modelOptions(models: ModelEntry[], settings: unknown): ModelOptions {
  const pick = pickOf(settings)
  const chosen = models.find((model) => model.value === pick.model)
  const fallback = chosen ? undefined : listedDefault(models)
  if (fallback) {
    return {
      model: fallback.entry.value,
      ...(fallback.effort ? { effort: fallback.effort } : {}),
      ...(fallback.entry.adaptiveThinking ? { thinking: ADAPTIVE_THINKING } : {})
    }
  }
  const effective = chosen ?? models[0]
  if (!effective) return { thinking: ADAPTIVE_THINKING }
  const effort = effective.efforts.find((level) => level === pick.effort)
  return {
    ...(chosen ? { model: chosen.value } : {}),
    ...(effort ? { effort } : {}),
    ...(effective.adaptiveThinking ? { thinking: ADAPTIVE_THINKING } : {})
  }
}

/** Keeps a saved pick only while `models` still offers it; otherwise the default pick, or the first model. */
export function normalizeSettings(models: ModelEntry[], saved: unknown): ModelSettings {
  const pick = pickOf(saved)
  const kept = models.find((entry) => entry.value === pick.model)
  const fallback = kept ? undefined : listedDefault(models)
  if (fallback) return { model: fallback.entry.value, effort: fallback.effort ?? null }
  const model = kept ?? models[0]
  if (!model) return { model: null, effort: null }
  return {
    model: model.value,
    effort: model.efforts.find((level) => level === pick.effort) ?? null
  }
}

/**
 * Why `value` is not a pick from `models`, or `undefined` when it is: an object holding a
 * listed model and either a `null` effort or one of that model's listed efforts.
 */
export function modelSettingsProblem(models: ModelEntry[], value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return 'The model settings must be an object.'
  const { model, effort } = value as Partial<Record<keyof ModelSettings, unknown>>
  const entry = models.find((candidate) => candidate.value === model)
  if (!entry) return 'The model is not available.'
  if (effort !== null && !entry.efforts.some((level) => level === effort)) {
    return 'The effort level is not available for this model.'
  }
  return undefined
}
