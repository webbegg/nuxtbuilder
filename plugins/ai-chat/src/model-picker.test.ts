import { describe, expect, it } from 'vitest'
import { DEFAULT_EFFORT, effortItems, modelItems, pickEffort, pickModel } from './model-picker'
import type { ModelEntry } from './models'

const MODELS: ModelEntry[] = [
  {
    value: 'default',
    name: 'Default (recommended)',
    description: 'Opus 5.5',
    efforts: ['low', 'xhigh'],
    adaptiveThinking: true
  },
  { value: 'haiku', name: 'Haiku 4.5', description: 'Fastest', efforts: [], adaptiveThinking: false }
]

describe('model picker', () => {
  it('offers every listed model by name', () => {
    expect(modelItems(MODELS)).toEqual([
      { label: 'Default (recommended)', value: 'default', description: 'Opus 5.5' },
      { label: 'Haiku 4.5', value: 'haiku', description: 'Fastest' }
    ])
  })

  it("offers the model's own effort levels, after letting the model decide", () => {
    expect(effortItems(MODELS, 'default')).toEqual([
      { label: 'Default effort', value: DEFAULT_EFFORT },
      { label: 'Low', value: 'low' },
      { label: 'Extra High', value: 'xhigh' }
    ])
  })

  it('offers no effort levels for a model that takes none, or an unknown one', () => {
    expect(effortItems(MODELS, 'haiku')).toEqual([])
    expect(effortItems(MODELS, null)).toEqual([])
  })

  it('keeps the effort when the new model takes it, and lets the model decide otherwise', () => {
    expect(pickModel(MODELS, { model: 'default', effort: 'xhigh' }, 'haiku')).toEqual({
      model: 'haiku',
      effort: null
    })
    expect(pickModel(MODELS, { model: 'haiku', effort: null }, 'default')).toEqual({
      model: 'default',
      effort: null
    })
  })

  it('picks an effort, or none for the default one', () => {
    expect(pickEffort({ model: 'default', effort: null }, 'low')).toEqual({
      model: 'default',
      effort: 'low'
    })
    expect(pickEffort({ model: 'default', effort: 'low' }, DEFAULT_EFFORT)).toEqual({
      model: 'default',
      effort: null
    })
  })
})
