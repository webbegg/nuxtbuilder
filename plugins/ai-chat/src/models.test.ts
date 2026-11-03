// Ported from cclient's `src/main/models.test.js` and `src/renderer/src/chat/modelSettings.test.js`.
import { describe, expect, it } from 'vitest'
import {
  EFFORT_LABELS,
  modelOptions,
  modelSettingsProblem,
  normalizeSettings,
  toModelList,
  type ModelEntry
} from './models'

const SDK_MODELS = [
  {
    value: 'default',
    displayName: 'Default (recommended)',
    description: 'Opus 5.5 · Best for everyday, complex tasks',
    supportsEffort: true,
    supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'] as const,
    supportsAdaptiveThinking: true
  },
  {
    value: 'claude-haiku-4-5-20251001',
    displayName: 'Haiku 4.5',
    description: 'Fastest for quick answers'
  }
]

describe('toModelList', () => {
  it('keeps what the composer needs', () => {
    expect(toModelList(SDK_MODELS.map((model) => ({ ...model })) as never)).toEqual([
      {
        value: 'default',
        name: 'Default (recommended)',
        description: 'Opus 5.5 · Best for everyday, complex tasks',
        efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
        adaptiveThinking: true
      },
      {
        value: 'claude-haiku-4-5-20251001',
        name: 'Haiku 4.5',
        description: 'Fastest for quick answers',
        efforts: [],
        adaptiveThinking: false
      }
    ])
  })
})

const MODELS = toModelList(SDK_MODELS as never)
const ADAPTIVE = { type: 'adaptive', display: 'summarized' }

describe('modelOptions', () => {
  it('passes a listed model and a supported effort to the query', () => {
    expect(modelOptions(MODELS, { model: 'default', effort: 'xhigh' })).toEqual({
      model: 'default',
      effort: 'xhigh',
      thinking: ADAPTIVE
    })
  })

  it('drops an unknown model, an unsupported effort and adaptive thinking it cannot use', () => {
    expect(modelOptions(MODELS, { model: '--evil', effort: 'max' })).toEqual({
      effort: 'max',
      thinking: ADAPTIVE
    })
    expect(modelOptions(MODELS, { model: 'claude-haiku-4-5-20251001', effort: 'high' })).toEqual({
      model: 'claude-haiku-4-5-20251001'
    })
    expect(modelOptions(MODELS, { model: 'default', effort: 'turbo' })).toEqual({
      model: 'default',
      thinking: ADAPTIVE
    })
  })

  it('without a selection or a model list it keeps the previous defaults', () => {
    expect(modelOptions(MODELS, undefined)).toEqual({ thinking: ADAPTIVE })
    expect(modelOptions([], { model: 'opus', effort: 'high' })).toEqual({ thinking: ADAPTIVE })
  })
})

const PICKER_MODELS: ModelEntry[] = [
  {
    value: 'default',
    name: 'Default (recommended)',
    description: '',
    efforts: ['low', 'high', 'xhigh'],
    adaptiveThinking: true
  },
  { value: 'haiku-old', name: 'Haiku 4.5', description: '', efforts: [], adaptiveThinking: false }
]

describe('model settings', () => {
  it('labels the effort levels', () => {
    expect(EFFORT_LABELS).toEqual({
      low: 'Low',
      medium: 'Medium',
      high: 'High',
      xhigh: 'Extra High',
      max: 'Max'
    })
  })

  it('keeps a saved selection the models still support', () => {
    expect(normalizeSettings(PICKER_MODELS, { model: 'default', effort: 'xhigh' })).toEqual({
      model: 'default',
      effort: 'xhigh'
    })
  })

  it('falls back to the first model and default effort for stale or unsupported values', () => {
    expect(normalizeSettings(PICKER_MODELS, { model: 'gone', effort: 'xhigh' })).toEqual({
      model: 'default',
      effort: 'xhigh'
    })
    expect(normalizeSettings(PICKER_MODELS, { model: 'haiku-old', effort: 'high' })).toEqual({
      model: 'haiku-old',
      effort: null
    })
    expect(normalizeSettings(PICKER_MODELS, null)).toEqual({ model: 'default', effort: null })
    expect(normalizeSettings(PICKER_MODELS, 'not settings')).toEqual({
      model: 'default',
      effort: null
    })
    expect(normalizeSettings([], { model: 'x', effort: 'high' })).toEqual({
      model: null,
      effort: null
    })
  })

  it('accepts only a listed model with no effort or one of its listed efforts', () => {
    expect(modelSettingsProblem(PICKER_MODELS, { model: 'default', effort: 'xhigh' })).toBeUndefined()
    expect(modelSettingsProblem(PICKER_MODELS, { model: 'haiku-old', effort: null })).toBeUndefined()
  })

  it.each([
    ['no settings', undefined, 'The model settings must be an object.'],
    ['a string', 'default', 'The model settings must be an object.'],
    ['an unlisted model', { model: '--evil', effort: null }, 'The model is not available.'],
    ['no model', { model: null, effort: null }, 'The model is not available.'],
    ['an unlisted effort', { model: 'default', effort: 'turbo' }, 'The effort level is not available for this model.'],
    ['an effort the model lacks', { model: 'haiku-old', effort: 'high' }, 'The effort level is not available for this model.'],
    ['a missing effort', { model: 'default' }, 'The effort level is not available for this model.']
  ])('refuses %s', (_name, value, problem) => {
    expect(modelSettingsProblem(PICKER_MODELS, value)).toBe(problem)
  })
})
