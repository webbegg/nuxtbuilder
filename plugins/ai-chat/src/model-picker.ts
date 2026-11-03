// What the chat page's model and effort selects show, and the pick each choice makes.
// Pure: no Vue, Nuxt or Electron imports.
import {
  EFFORT_LABELS,
  normalizeSettings,
  type EffortLevel,
  type ModelEntry,
  type ModelSettings
} from './models'

/** The effort select's value for "let the model decide" (a select item cannot be `null`). */
export const DEFAULT_EFFORT = 'default'

export interface PickerItem<V extends string = string> {
  label: string
  value: V
  description?: string
}

/** The model select's items: every listed model. */
export const modelItems = (models: ModelEntry[]): PickerItem[] =>
  models.map(({ name, value, description }) => ({ label: name, value, description }))

/**
 * The effort select's items for `model`: the default effort, then the model's own levels;
 * none when the model takes no effort level or is not listed.
 */
export function effortItems(
  models: ModelEntry[],
  model: string | null
): PickerItem<EffortLevel | typeof DEFAULT_EFFORT>[] {
  const efforts = models.find((entry) => entry.value === model)?.efforts ?? []
  if (efforts.length === 0) return []
  return [
    { label: 'Default effort', value: DEFAULT_EFFORT },
    ...efforts.map((level) => ({ label: EFFORT_LABELS[level], value: level }))
  ]
}

/** The pick once `model` is chosen: its effort stays only when the new model takes it. */
export const pickModel = (
  models: ModelEntry[],
  current: ModelSettings,
  model: string
): ModelSettings => normalizeSettings(models, { model, effort: current.effort })

/** The pick once `effort` is chosen (`DEFAULT_EFFORT` lets the model decide). */
export const pickEffort = (
  current: ModelSettings,
  effort: EffortLevel | typeof DEFAULT_EFFORT
): ModelSettings => ({ model: current.model, effort: effort === DEFAULT_EFFORT ? null : effort })
