import { beforeEach, describe, expect, it, vi } from 'vitest'

// The preload runs in Electron's sandbox: here `electron` and the generated channel list are
// fakes, and the API it exposes is read from `contextBridge.exposeInMainWorld`.
const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  getPathForFile: vi.fn(),
  invoke: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: electron.invoke, on: vi.fn(), removeListener: vi.fn() },
  webUtils: { getPathForFile: electron.getPathForFile }
}))

vi.mock('#desktop/channels', () => ({ default: [] }))
vi.mock('#desktop/shell', () => ({ default: { assistantPanel: null } }))

/** The API the preload exposes to the page as `window.desktop`. */
async function exposedApi(): Promise<DesktopApi> {
  vi.resetModules()
  electron.exposeInMainWorld.mockClear()
  await import('./index')
  expect(electron.exposeInMainWorld).toHaveBeenCalledWith('desktop', expect.any(Object))
  return electron.exposeInMainWorld.mock.calls[0]![1] as DesktopApi
}

describe('the preload page commands', () => {
  it('sends the page’s commands to the host and takes a run listener', async () => {
    const desktop = await exposedApi()
    electron.invoke.mockClear()
    await desktop.setCommands([{ id: 'tasks.new', label: 'New task' }])
    expect(electron.invoke).toHaveBeenCalledWith('desktop:set-commands', [
      { id: 'tasks.new', label: 'New task' }
    ])
    expect(desktop.onRunCommand(vi.fn())).toEqual(expect.any(Function))
  })
})

describe('the preload pathForFile', () => {
  beforeEach(() => {
    electron.getPathForFile.mockReset()
    electron.invoke.mockReset()
  })

  it('answers the path webUtils gives for the File, with no IPC', async () => {
    const desktop = await exposedApi()
    const file = new File(['notes'], 'notes.md')
    electron.getPathForFile.mockReturnValue('/Users/ada/notes.md')

    expect(desktop.pathForFile(file)).toBe('/Users/ada/notes.md')
    expect(electron.getPathForFile).toHaveBeenCalledWith(file)
    expect(electron.invoke).not.toHaveBeenCalled()
  })

  it("answers '' for a File built in the page, as webUtils does", async () => {
    const desktop = await exposedApi()
    electron.getPathForFile.mockReturnValue('')

    expect(desktop.pathForFile(new File([], 'pasted.png'))).toBe('')
  })
})

describe('the preload notifications switch', () => {
  beforeEach(() => electron.invoke.mockReset())

  it('reads and sets the switch on the built-in notifications channels', async () => {
    const desktop = await exposedApi()
    electron.invoke.mockResolvedValueOnce(true).mockResolvedValueOnce(false)

    await expect(desktop.getNotificationsEnabled()).resolves.toBe(true)
    await expect(desktop.setNotificationsEnabled(false)).resolves.toBe(false)
    expect(electron.invoke.mock.calls).toEqual([
      ['desktop:get-notifications-enabled'],
      ['desktop:set-notifications-enabled', false]
    ])
  })
})
