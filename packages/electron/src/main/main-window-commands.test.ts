import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import {
  createMainWindowCommands,
  type CommandsWindow,
  type MainWindowCommands
} from './main-window-commands'
import { RUN_COMMAND_CHANNEL } from './page-commands'

const COMMANDS = [{ id: 'tasks.new', label: 'New task' }]

interface FakeWindow extends CommandsWindow {
  destroyed: boolean
  emit(event: string): void
  webContents: CommandsWindow['webContents'] & { loading: boolean; emit(event: string): void }
  sent: Array<[string, unknown]>
}

/** A main window whose page is `loading` or not, recording what it was sent. */
function fakeWindow({ loading = false } = {}): FakeWindow {
  const events = new EventEmitter()
  const page = new EventEmitter()
  const sent: Array<[string, unknown]> = []
  const window = {
    destroyed: false,
    isDestroyed: () => window.destroyed,
    on: (event: 'closed', listener: () => void) => events.on(event, listener),
    emit: (event: string) => void events.emit(event),
    webContents: {
      loading,
      isLoading: () => window.webContents.loading,
      send: (channel: string, request: unknown) => void sent.push([channel, request]),
      on: (event: 'did-navigate' | 'render-process-gone', listener: () => void) =>
        page.on(event, listener),
      emit: (event: string) => void page.emit(event)
    },
    sent
  }
  return window
}

/** Main-window commands over a main window the test sets, with `window` tracked. */
function setup(window = fakeWindow()): {
  commands: MainWindowCommands['commands']
  window: FakeWindow
  setMain: (next: CommandsWindow | undefined) => void
} {
  let main: CommandsWindow | undefined = window
  const { commands, track } = createMainWindowCommands(() => main)
  track(window)
  return { commands, window, setMain: (next: CommandsWindow | undefined) => void (main = next) }
}

describe('createMainWindowCommands', () => {
  it("hears the list from the main window's page only", () => {
    const { commands, window } = setup()
    commands.publish({}, COMMANDS)
    expect(commands.list()).toEqual([])
    commands.publish(window.webContents, COMMANDS)
    expect(commands.list()).toEqual(COMMANDS)
  })

  it("sends a run to the main window's page", () => {
    const { commands, window } = setup()
    commands.publish(window.webContents, COMMANDS)
    void commands.run('tasks.new')
    expect(window.sent).toEqual([
      [RUN_COMMAND_CHANNEL, { requestId: expect.any(String), id: 'tasks.new' }]
    ])
  })

  it('refuses a run while the page is still loading, as its commands are not known yet', async () => {
    const { commands, window } = setup()
    commands.publish(window.webContents, COMMANDS)
    window.webContents.loading = true
    await expect(commands.run('tasks.new')).rejects.toThrow(
      'No page is ready to run the command in.'
    )
    expect(window.sent).toEqual([])
  })

  it('refuses a run once the window is destroyed', async () => {
    const { commands, window } = setup()
    commands.publish(window.webContents, COMMANDS)
    window.destroyed = true
    await expect(commands.run('tasks.new')).rejects.toThrow(
      'No page is ready to run the command in.'
    )
  })

  it.each(['did-navigate', 'render-process-gone'])(
    'forgets the list and fails waiting runs on %s',
    async (event) => {
      const { commands, window } = setup()
      commands.publish(window.webContents, COMMANDS)
      const running = commands.run('tasks.new')
      window.webContents.emit(event)
      expect(commands.list()).toEqual([])
      await expect(running).rejects.toThrow('The page went away before it answered.')
    }
  )

  it('forgets the list when the main window closes, whichever close listener runs first', () => {
    const { commands, window, setMain } = setup()
    commands.publish(window.webContents, COMMANDS)
    setMain(undefined)
    window.emit('closed')
    expect(commands.list()).toEqual([])
  })

  it("keeps the new main window's list when an older window navigates or closes", () => {
    const { commands, window: old, setMain } = setup()
    const next = fakeWindow()
    setMain(next)
    commands.publish(next.webContents, COMMANDS)
    old.webContents.emit('did-navigate')
    old.emit('closed')
    expect(commands.list()).toEqual(COMMANDS)
  })
})
