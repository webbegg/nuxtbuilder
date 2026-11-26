import { describe, expect, it, vi } from 'vitest'
import {
  addCommand,
  assistantCommands,
  checkCommand,
  commandItems,
  registerCommand,
  removeCommand,
  runAssistantCommand,
  shortcutsConfig,
  type AppCommand
} from './commands'

const command = (overrides: Partial<AppCommand> = {}): AppCommand => ({
  id: 'notes.new',
  label: 'New note',
  run: vi.fn(),
  ...overrides
})

describe('checkCommand', () => {
  it('accepts a command with or without a shortcut', () => {
    expect(() => checkCommand(command())).not.toThrow()
    expect(() => checkCommand(command({ shortcut: 'meta_shift_n', icon: 'i-lucide-plus' }))).not.toThrow()
    expect(() => checkCommand(command({ shortcut: 'alt_arrowup' }))).not.toThrow()
    expect(() => checkCommand(command({ shortcut: 'f5' }))).not.toThrow()
  })

  it('rejects a command without an id, a label or a run function', () => {
    expect(() => checkCommand(command({ id: '' }))).toThrowError(/id/)
    expect(() => checkCommand(command({ label: ' ' }))).toThrowError(/"notes\.new".*label/)
    expect(() => checkCommand(command({ run: undefined as never }))).toThrowError(/"notes\.new".*run/)
  })

  it('rejects a shortcut that is not one, naming the command', () => {
    for (const shortcut of ['', 'meta+n', 'meta_', 'hyper_n', 'meta_nn', 'g-d', 'Meta_N', 'meta_meta_n']) {
      expect(() => checkCommand(command({ shortcut }))).toThrowError(/"notes\.new".*shortcut/)
    }
  })

  // The host's menu takes these before the page sees them, and ⌘K opens the palette.
  it('rejects a shortcut the app already uses, in any modifier order', () => {
    for (const shortcut of ['meta_q', 'meta_w', 'meta_c', 'shift_meta_z', 'meta_k', 'meta_,', 'meta_r', 'ctrl_meta_f']) {
      expect(() => checkCommand(command({ shortcut }))).toThrowError(/"notes\.new".*already/)
    }
  })

  // Off macOS the menu's keys are Ctrl ones (`meta` is Ctrl there), with a few of their own.
  it('rejects the Ctrl forms of those, and the Windows and Linux menu keys', () => {
    for (const shortcut of ['ctrl_c', 'ctrl_v', 'ctrl_k', 'shift_ctrl_z', 'ctrl_y', 'meta_y', 'ctrl_shift_i', 'f11', 'alt_f4']) {
      expect(() => checkCommand(command({ shortcut }))).toThrowError(/"notes\.new".*already/)
    }
    expect(() => checkCommand(command({ shortcut: 'ctrl_meta_n' }))).not.toThrow()
  })

  // A plain key, or Shift and a character, is typing: such a command would take it from the user.
  it('rejects a shortcut without meta, ctrl or alt, but for a function key', () => {
    for (const shortcut of ['n', 'enter', 'space', 'shift_a', 'backspace']) {
      expect(() => checkCommand(command({ shortcut }))).toThrowError(/"notes\.new".*meta, ctrl or alt/)
    }
    expect(() => checkCommand(command({ shortcut: 'shift_f5' }))).not.toThrow()
  })
})

describe('addCommand / removeCommand', () => {
  it('appends, and replaces an earlier command of the same id', () => {
    const first = command()
    const other = command({ id: 'notes.archive', label: 'Archive' })
    const again = command({ label: 'New note (again)' })
    expect(addCommand(addCommand(addCommand([], first), other), again)).toEqual([other, again])
  })

  it('removes only the command it was given, not a later one of the same id', () => {
    const first = command()
    const again = command({ label: 'Again' })
    const list = addCommand(addCommand([], first), again)
    expect(removeCommand(list, first)).toEqual([again])
    expect(removeCommand(list, again)).toEqual([])
  })
})

describe('registerCommand', () => {
  /** A component's scope: `onDispose` as `onScopeDispose`, `end()` as its unmount. */
  const scope = () => {
    const disposers: Array<() => void> = []
    return { onDispose: (fn: () => void) => void disposers.push(fn), end: () => disposers.forEach(fn => fn()) }
  }

  it('adds the command, and removes it when the scope that registered it ends', () => {
    const list = { value: [] as AppCommand[] }
    const page = scope()
    registerCommand(list, command(), page.onDispose)
    expect(list.value.map(item => item.id)).toEqual(['notes.new'])
    page.end()
    expect(list.value).toEqual([])
  })

  // A page re-mounted before the old one unmounts registers the same id again.
  it('keeps the newer command of an id when the older scope ends after it', () => {
    const list = { value: [] as AppCommand[] }
    const older = scope()
    const newer = scope()
    registerCommand(list, command({ label: 'Old' }), older.onDispose)
    registerCommand(list, command({ label: 'New' }), newer.onDispose)
    older.end()
    expect(list.value.map(item => item.label)).toEqual(['New'])
  })

  it('stays until removed outside a scope, and checks the command first', () => {
    const list = { value: [] as AppCommand[] }
    const remove = registerCommand(list, command())
    expect(list.value).toHaveLength(1)
    remove()
    expect(list.value).toEqual([])
    expect(() => registerCommand(list, command({ shortcut: 'meta_c' }))).toThrowError(/already/)
    expect(list.value).toEqual([])
  })
})

describe('shortcutsConfig', () => {
  it('binds each shortcut to its command, kept from inputs unless the command allows typing', () => {
    const save = command({ id: 'save', shortcut: 'meta_s' })
    const send = command({ id: 'send', shortcut: 'meta_enter', whileTyping: true })
    const config = shortcutsConfig([save, command({ id: 'plain' }), send])

    expect(Object.keys(config)).toEqual(['meta_s', 'meta_enter'])
    expect(config.meta_s!.usingInput).toBe(false)
    expect(config.meta_enter!.usingInput).toBe(true)
    config.meta_s!.handler()
    expect(save.run).toHaveBeenCalledOnce()
  })

  it('gives a shortcut to the command registered last', () => {
    const app = command({ id: 'app', shortcut: 'meta_n' })
    const page = command({ id: 'page', shortcut: 'meta_n' })
    shortcutsConfig([app, page]).meta_n!.handler()
    expect(page.run).toHaveBeenCalledOnce()
    expect(app.run).not.toHaveBeenCalled()
  })

  it('reports a command that fails instead of throwing from the key press', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const config = shortcutsConfig([
      command({ shortcut: 'meta_n', run: () => Promise.reject(new Error('nope')) }),
      command({ id: 'sync', shortcut: 'meta_j', run: () => { throw new Error('boom') } })
    ])
    expect(() => config.meta_j!.handler()).not.toThrow()
    config.meta_n!.handler()
    await Promise.resolve()
    expect(error.mock.calls.map(call => call[0])).toEqual([
      '[commands] "sync" failed',
      '[commands] "notes.new" failed'
    ])
    error.mockRestore()
  })
})

describe('commandItems', () => {
  it('lists the commands for the palette, latest first, with their keys', () => {
    const run = vi.fn()
    const items = commandItems([
      command({ id: 'a', label: 'Archive' }),
      command({ id: 'b', label: 'New note', icon: 'i-lucide-plus', shortcut: 'meta_shift_n', run })
    ])
    expect(items.map(({ label, icon, kbds }) => ({ label, icon, kbds }))).toEqual([
      { label: 'New note', icon: 'i-lucide-plus', kbds: ['meta', 'shift', 'n'] },
      { label: 'Archive', icon: undefined, kbds: undefined }
    ])
    items[0]!.onSelect()
    expect(run).toHaveBeenCalledOnce()
  })
})

describe('assistantCommands', () => {
  it('lists the commands for the assistant, latest first, as ids and labels', () => {
    const list = [command(), command({ id: 'tasks.new', label: 'New task', shortcut: 'meta_shift_n' })]
    expect(assistantCommands(list)).toEqual([
      { id: 'tasks.new', label: 'New task' },
      { id: 'notes.new', label: 'New note' }
    ])
  })

  it('leaves out the commands marked assistant: false and those the host would refuse', () => {
    const list = [
      command({ id: 'assistant.toggle', assistant: false }),
      command({ id: 'x'.repeat(101) }),
      command({ id: 'long', label: 'L'.repeat(150) })
    ]
    expect(assistantCommands(list)).toEqual([{ id: 'long', label: 'L'.repeat(100) }])
  })

  it('lists at most 100, the latest', () => {
    const list = Array.from({ length: 120 }, (_, index) => command({ id: `c${index}` }))
    const listed = assistantCommands(list)
    expect(listed).toHaveLength(100)
    expect(listed[0]!.id).toBe('c119')
  })
})

describe('runAssistantCommand', () => {
  it('runs the command of that id and waits for it', async () => {
    let done = false
    const run = vi.fn(async () => {
      await Promise.resolve()
      done = true
    })
    await runAssistantCommand([command({ run })], 'notes.new')
    expect(done).toBe(true)
  })

  it('refuses an id the page does not offer the assistant, and passes on a failure', async () => {
    const hidden = command({ id: 'assistant.toggle', assistant: false })
    await expect(runAssistantCommand([hidden], 'assistant.toggle')).rejects.toThrow('The page has no command "assistant.toggle".')
    const failing = command({ run: () => Promise.reject(new Error('No folder.')) })
    await expect(runAssistantCommand([failing], 'notes.new')).rejects.toThrow('No folder.')
  })
})
