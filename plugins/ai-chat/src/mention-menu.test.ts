// The @ menu of the prompt: what it shows as the user types, and its keys.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMentionMenu, type MentionMenuState } from './mention-menu'
import type { MentionEntry } from './mentions'

const ENTRIES: MentionEntry[] = [
  { path: 'src', kind: 'directory' },
  { path: 'src/claude.ts', kind: 'file' },
  { path: 'README.md', kind: 'file' }
]

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup({ linked = true, entries = ENTRIES } = {}) {
  const search = vi.fn<(query: string) => Promise<MentionEntry[]>>(async () => entries)
  const state: MentionMenuState = { mention: null, entries: [], active: 0 }
  const menu = createMentionMenu(search, state, { enabled: () => linked })
  /** Types `text`, with the caret at its end, and waits for the search. */
  const type = async (text: string) => {
    menu.update(text, text.length)
    await vi.runAllTimersAsync()
  }
  return { search, state, menu, type }
}

describe('the @ menu', () => {
  it('lists what the search answers for the word after the @ at the caret', async () => {
    const { search, state, type } = setup()

    await type('look at @cla')

    expect(search).toHaveBeenCalledExactlyOnceWith('cla')
    expect(state.entries).toEqual(ENTRIES)
    expect(state.active).toBe(0)
  })

  it('searches once the user pauses typing', async () => {
    const { search, menu } = setup()

    menu.update('@c', 2)
    menu.update('@cl', 3)
    menu.update('@cla', 4)
    await vi.runAllTimersAsync()

    expect(search).toHaveBeenCalledExactlyOnceWith('cla')
  })

  it('closes once the caret leaves the @ word', async () => {
    const { state, type } = setup()
    await type('@cla')

    await type('@cla ')

    expect(state).toEqual({ mention: null, entries: [], active: 0 })
  })

  it("doesn't open in an unlinked chat", async () => {
    const { search, state, type } = setup({ linked: false })

    await type('@cla')

    expect(search).not.toHaveBeenCalled()
    expect(state.entries).toEqual([])
  })

  it('moves the highlight with the arrow keys, wrapping around', async () => {
    const { state, menu, type } = setup()
    await type('@')
    const key = (name: string) => menu.keydown(name, '@', 1).handled

    expect(key('ArrowDown')).toBe(true)
    expect(state.active).toBe(1)
    key('ArrowDown')
    key('ArrowDown')
    expect(state.active).toBe(0)
    expect(key('ArrowUp')).toBe(true)
    expect(state.active).toBe(2)
  })

  it.each(['Enter', 'Tab'])('inserts the highlighted entry on %s and closes', async key => {
    const { state, menu, type } = setup()
    await type('see @cla')
    menu.keydown('ArrowDown', 'see @cla', 8)

    expect(menu.keydown(key, 'see @cla', 8)).toEqual({
      handled: true,
      edit: { text: 'see @src/claude.ts ', caret: 19 }
    })
    expect(state).toEqual({ mention: null, entries: [], active: 0 })
  })

  it('inserts an entry picked with the mouse', async () => {
    const { state, menu, type } = setup()
    await type('@')

    expect(menu.choose(ENTRIES[0]!, '@', 1)).toEqual({ text: '@src/ ', caret: 6 })
    expect(state.entries).toEqual([])
  })

  it('closes on Esc, leaving the text as it is', async () => {
    const { state, menu, type } = setup()
    await type('@cla')

    expect(menu.keydown('Escape', '@cla', 4)).toEqual({ handled: true })
    expect(state).toEqual({ mention: null, entries: [], active: 0 })
  })

  it('leaves other keys, and every key while it is closed, to the prompt', async () => {
    const { menu, type } = setup()

    expect(menu.keydown('Enter', 'hello', 5)).toEqual({ handled: false })
    await type('@cla')
    expect(menu.keydown('a', '@cla', 4)).toEqual({ handled: false })
  })

  it('stays closed when nothing matches, leaving Enter to the prompt', async () => {
    const { state, menu, type } = setup({ entries: [] })
    await type('@zzz')

    expect(state.entries).toEqual([])
    expect(menu.keydown('Enter', '@zzz', 4)).toEqual({ handled: false })
  })

  it('shows nothing when the search fails', async () => {
    const { search, state, type } = setup()
    search.mockRejectedValueOnce(new Error('no folder'))

    await type('@cla')

    expect(state.entries).toEqual([])
  })

  it('ignores an answer that arrives after the menu closed', async () => {
    let answer: (entries: MentionEntry[]) => void = () => {}
    const search = vi.fn(() => new Promise<MentionEntry[]>(resolve => (answer = resolve)))
    const state: MentionMenuState = { mention: null, entries: [], active: 0 }
    const menu = createMentionMenu(search, state, { enabled: () => true })
    menu.update('@cla', 4)
    await vi.runAllTimersAsync()

    menu.close()
    answer(ENTRIES)
    await vi.runAllTimersAsync()

    expect(state.entries).toEqual([])
  })
})
