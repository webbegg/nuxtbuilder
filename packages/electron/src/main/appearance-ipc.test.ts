import { describe, expect, it, vi, type Mock } from 'vitest'
import { DEFAULT_APPEARANCE, type Appearance, type AppearanceStore } from './appearance-store'
import { createAppearanceHandlers } from './appearance-ipc'

const DARK: Appearance = { colorMode: 'dark', primary: 'emerald', neutral: 'zinc' }
const EVENT = { id: 'event' }

function setup(options: { trusted?: boolean; saveError?: Error } = {}): {
  handlers: ReturnType<typeof createAppearanceHandlers<typeof EVENT>>
  save: Mock
  guard: Mock
  onApplied: Mock
} {
  const { trusted = true, saveError } = options
  const save = vi.fn(async (input: unknown): Promise<Appearance> => {
    if (saveError) throw saveError
    return input as Appearance
  })
  const store: AppearanceStore = { load: vi.fn(), save }
  const guard = vi.fn((): void => {
    if (!trusted) throw new Error('Untrusted IPC sender')
  })
  const onApplied = vi.fn()
  const handlers = createAppearanceHandlers({
    store,
    guard,
    onApplied,
    initial: DEFAULT_APPEARANCE
  })
  return { handlers, save, guard, onApplied }
}

describe('get', () => {
  it('returns the current preferences to a trusted sender', async () => {
    const { handlers, guard } = setup()
    await expect(handlers.get(EVENT)).resolves.toEqual(DEFAULT_APPEARANCE)
    expect(guard).toHaveBeenCalledWith(EVENT)
  })

  it('rejects an untrusted sender and returns nothing', async () => {
    const { handlers } = setup({ trusted: false })
    await expect(handlers.get(EVENT)).rejects.toThrow('Untrusted IPC sender')
  })
})

describe('set', () => {
  it('rejects an untrusted sender without saving or applying', async () => {
    const { handlers, save, onApplied } = setup({ trusted: false })
    await expect(handlers.set(EVENT, DARK)).rejects.toThrow('Untrusted IPC sender')
    expect(save).not.toHaveBeenCalled()
    expect(onApplied).not.toHaveBeenCalled()
    expect(handlers.current()).toEqual(DEFAULT_APPEARANCE)
  })

  it.each([
    ['null', null],
    ['a string', 'dark'],
    ['an array', []],
    ['invalid values', { colorMode: 'purple', primary: 'not-a-color', neutral: 'slate' }]
  ])('rejects %s without saving or applying', async (_label, payload) => {
    const { handlers, save, onApplied } = setup()
    await expect(handlers.set(EVENT, payload)).rejects.toThrow('Invalid appearance')
    expect(save).not.toHaveBeenCalled()
    expect(onApplied).not.toHaveBeenCalled()
    expect(handlers.current()).toEqual(DEFAULT_APPEARANCE)
  })

  it('persists a valid payload, applies it and returns the saved value', async () => {
    const { handlers, save, onApplied } = setup()
    await expect(handlers.set(EVENT, DARK)).resolves.toEqual(DARK)
    expect(save).toHaveBeenCalledWith(DARK)
    expect(onApplied).toHaveBeenCalledWith(DARK)
    expect(handlers.current()).toEqual(DARK)
    await expect(handlers.get(EVENT)).resolves.toEqual(DARK)
  })

  it('rejects when saving fails, without applying or changing the current value', async () => {
    const { handlers, onApplied } = setup({ saveError: new Error('disk full') })
    await expect(handlers.set(EVENT, DARK)).rejects.toThrow('disk full')
    expect(onApplied).not.toHaveBeenCalled()
    expect(handlers.current()).toEqual(DEFAULT_APPEARANCE)
  })
})
