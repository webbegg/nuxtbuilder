import { describe, expect, it, vi, type Mock } from 'vitest'
import {
  OPENED_AT_LOGIN_ARG,
  autostartDirectory,
  createLoginItem,
  createLoginItemDefaultMarker,
  type AutostartFs,
  type ElectronLoginItemPort,
  type ElectronLoginItemSettings,
  type LoginItem,
  type LoginItemOptions
} from './login-item'

const APP_ID = 'com.acme.notes'
const EXEC = '/opt/Acme Notes/acme-notes'
const AUTOSTART_DIR = '/home/ada/.config/autostart'
const DESKTOP_FILE = `${AUTOSTART_DIR}/${APP_ID}.desktop`

interface FakeElectron {
  current: ElectronLoginItemSettings
  getLoginItemSettings: Mock<ElectronLoginItemPort['getLoginItemSettings']>
  setLoginItemSettings: Mock<ElectronLoginItemPort['setLoginItemSettings']>
}

interface FakeDisk {
  fs: AutostartFs
  files: Map<string, string>
  calls: string[]
}

function fakeElectron(settings: Partial<ElectronLoginItemSettings> = {}): FakeElectron {
  const port: FakeElectron = {
    current: { openAtLogin: false, ...settings } as ElectronLoginItemSettings,
    getLoginItemSettings: vi.fn(() => ({ ...port.current })),
    setLoginItemSettings: vi.fn((next) => {
      port.current = { ...port.current, openAtLogin: next.openAtLogin }
    })
  }
  return port
}

function fakeFs(files: Record<string, string> = {}, readError?: Error): FakeDisk {
  const map = new Map(Object.entries(files))
  const calls: string[] = []
  const fs: AutostartFs = {
    async readFile(path) {
      calls.push(`readFile:${path}`)
      if (readError) throw readError
      const content = map.get(path)
      if (content === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
      return content
    },
    async writeFile(path, data) {
      calls.push(`writeFile:${path}`)
      map.set(path, data)
    },
    async rename(from, to) {
      calls.push(`rename:${from}->${to}`)
      const content = map.get(from)
      if (content === undefined) throw new Error('rename source missing')
      map.delete(from)
      map.set(to, content)
    },
    async mkdir(path) {
      calls.push(`mkdir:${path}`)
    },
    async rm(path) {
      calls.push(`rm:${path}`)
      map.delete(path)
    }
  }
  return { fs, files: map, calls }
}

type CreateOptions = Partial<Omit<LoginItemOptions, 'electron'>> &
  Pick<LoginItemOptions, 'platform'> & { electron?: FakeElectron }

function create(options: CreateOptions): {
  item: LoginItem
  electron: FakeElectron
  disk: FakeDisk
} {
  const electron = options.electron ?? fakeElectron()
  const disk = fakeFs()
  const item = createLoginItem({
    appId: APP_ID,
    appName: 'Acme Notes',
    execPath: EXEC,
    argv: [EXEC],
    autostartDir: AUTOSTART_DIR,
    fs: disk.fs,
    log: { warn: vi.fn() },
    ...options,
    electron
  })
  return { item, electron, disk }
}

describe('login item: macOS', () => {
  it.each([
    ['enabled', 'enabled'],
    ['requires-approval', 'requires-approval'],
    ['not-registered', 'disabled'],
    ['not-found', 'disabled']
  ] as const)('reports the OS status %s as %s', async (status, state) => {
    const { item } = create({ platform: 'darwin', electron: fakeElectron({ status }) })
    expect(await item.getState()).toBe(state)
  })

  it('falls back to openAtLogin when the OS reports no status (before macOS 13)', async () => {
    const { item } = create({ platform: 'darwin', electron: fakeElectron({ openAtLogin: true }) })
    expect(await item.getState()).toBe('enabled')
  })

  it("switches through Electron's login-item API and reports the new state", async () => {
    const electron = fakeElectron({ status: 'not-registered' })
    electron.setLoginItemSettings.mockImplementation(() => {
      electron.current = { ...electron.current, status: 'requires-approval' }
    })
    const { item, disk } = create({ platform: 'darwin', electron })
    expect(await item.setEnabled(true)).toBe('requires-approval')
    expect(electron.setLoginItemSettings).toHaveBeenCalledExactlyOnceWith({ openAtLogin: true })
    expect(disk.calls).toEqual([])
  })

  it('detects a start at login from the OS', () => {
    const { item } = create({
      platform: 'darwin',
      electron: fakeElectron({ wasOpenedAtLogin: true })
    })
    expect(item.wasStartedAtLogin()).toBe(true)
  })

  it('is not started at login otherwise', () => {
    const { item } = create({ platform: 'darwin' })
    expect(item.wasStartedAtLogin()).toBe(false)
  })
})

describe('login item: Windows', () => {
  it("registers the entry named after the app's own app ID, with the hidden-start argument", async () => {
    const { item, electron } = create({ platform: 'win32' })
    expect(await item.setEnabled(true)).toBe('enabled')
    expect(electron.setLoginItemSettings).toHaveBeenCalledExactlyOnceWith({
      openAtLogin: true,
      path: EXEC,
      args: [OPENED_AT_LOGIN_ARG],
      name: APP_ID
    })
  })

  it('removes the entry when switched off', async () => {
    const { item, electron } = create({
      platform: 'win32',
      electron: fakeElectron({ openAtLogin: true })
    })
    expect(await item.setEnabled(false)).toBe('disabled')
    expect(electron.setLoginItemSettings).toHaveBeenCalledWith(
      expect.objectContaining({ openAtLogin: false, name: APP_ID })
    )
  })

  it('reads the state for the same executable and arguments it registers', async () => {
    const { item, electron } = create({
      platform: 'win32',
      electron: fakeElectron({ openAtLogin: true, executableWillLaunchAtLogin: true })
    })
    expect(await item.getState()).toBe('enabled')
    expect(electron.getLoginItemSettings).toHaveBeenCalledWith({
      path: EXEC,
      args: [OPENED_AT_LOGIN_ARG]
    })
  })

  it('reports disabled when the user turned the entry off in Task Manager', async () => {
    const { item } = create({
      platform: 'win32',
      electron: fakeElectron({ openAtLogin: true, executableWillLaunchAtLogin: false })
    })
    expect(await item.getState()).toBe('disabled')
  })

  it('detects a start at login from the hidden-start argument', () => {
    expect(
      create({ platform: 'win32', argv: [EXEC, OPENED_AT_LOGIN_ARG] }).item.wasStartedAtLogin()
    ).toBe(true)
    expect(create({ platform: 'win32', argv: [EXEC] }).item.wasStartedAtLogin()).toBe(false)
  })
})

describe('login item: Linux autostart entry', () => {
  it('writes a standard autostart desktop entry that starts the app hidden', async () => {
    const { item, electron, disk } = create({ platform: 'linux' })
    expect(await item.setEnabled(true)).toBe('enabled')
    expect(disk.files.get(DESKTOP_FILE)).toBe(
      [
        '[Desktop Entry]',
        'Type=Application',
        'Version=1.0',
        'Name=Acme Notes',
        `Exec="/opt/Acme Notes/acme-notes" ${OPENED_AT_LOGIN_ARG}`,
        'Terminal=false',
        'X-GNOME-Autostart-enabled=true',
        ''
      ].join('\n')
    )
    // Written through a temporary file so a crash never leaves a half-written entry.
    expect(disk.calls).toEqual([
      `mkdir:${AUTOSTART_DIR}`,
      `writeFile:${DESKTOP_FILE}.tmp`,
      `rename:${DESKTOP_FILE}.tmp->${DESKTOP_FILE}`,
      `readFile:${DESKTOP_FILE}`
    ])
    // Electron's login-item API does nothing on Linux.
    expect(electron.setLoginItemSettings).not.toHaveBeenCalled()
  })

  it('escapes the executable path as the desktop entry spec requires', async () => {
    const { item, disk } = create({ platform: 'linux', execPath: '/opt/a"b$c`d\\e%f/app' })
    await item.setEnabled(true)
    expect(disk.files.get(DESKTOP_FILE)).toContain(
      `Exec="/opt/a\\\\"b\\\\$c\\\\\`d\\\\\\\\e%%f/app" ${OPENED_AT_LOGIN_ARG}\n`
    )
  })

  it('removes the entry when switched off', async () => {
    const { item, disk } = create({ platform: 'linux' })
    await item.setEnabled(true)
    expect(await item.setEnabled(false)).toBe('disabled')
    expect(disk.files.has(DESKTOP_FILE)).toBe(false)
  })

  it('reports enabled when the entry exists and disabled when it does not', async () => {
    const { item } = create({ platform: 'linux' })
    expect(await item.getState()).toBe('disabled')
    await item.setEnabled(true)
    expect(await item.getState()).toBe('enabled')
  })

  it('reports disabled when the user turned the entry off in the desktop settings', async () => {
    for (const line of ['Hidden=true', 'X-GNOME-Autostart-enabled=false']) {
      const disk = fakeFs({ [DESKTOP_FILE]: `[Desktop Entry]\nExec=app\n${line}\n` })
      const { item } = create({ platform: 'linux', fs: disk.fs })
      expect(await item.getState()).toBe('disabled')
    }
  })

  it('reports disabled and warns when the entry cannot be read', async () => {
    const disk = fakeFs({}, Object.assign(new Error('EACCES'), { code: 'EACCES' }))
    const log = { warn: vi.fn() }
    const { item } = create({ platform: 'linux', fs: disk.fs, log })
    expect(await item.getState()).toBe('disabled')
    expect(log.warn).toHaveBeenCalled()
  })

  it('detects a start at login from the hidden-start argument', () => {
    expect(
      create({ platform: 'linux', argv: [EXEC, OPENED_AT_LOGIN_ARG] }).item.wasStartedAtLogin()
    ).toBe(true)
    expect(create({ platform: 'linux', argv: [EXEC] }).item.wasStartedAtLogin()).toBe(false)
  })
})

describe('login item: other platforms', () => {
  it('is unsupported and never touches the OS', async () => {
    const { item, electron, disk } = create({ platform: 'freebsd' })
    expect(await item.getState()).toBe('unsupported')
    expect(await item.setEnabled(true)).toBe('unsupported')
    expect(electron.setLoginItemSettings).not.toHaveBeenCalled()
    expect(disk.calls).toEqual([])
  })
})

describe('login item: autostart directory', () => {
  it('uses $XDG_CONFIG_HOME/autostart, or ~/.config/autostart when it is unset or relative', () => {
    expect(autostartDirectory({ XDG_CONFIG_HOME: '/cfg' }, '/home/ada')).toBe('/cfg/autostart')
    expect(autostartDirectory({}, '/home/ada')).toBe('/home/ada/.config/autostart')
    expect(autostartDirectory({ XDG_CONFIG_HOME: 'rel' }, '/home/ada')).toBe(
      '/home/ada/.config/autostart'
    )
  })
})

describe('login item: first-run default marker', () => {
  const MARKER = '/data/login-item.json'

  it('is not applied on first run, and is applied once marked', async () => {
    const disk = fakeFs()
    const marker = createLoginItemDefaultMarker({ filePath: MARKER, fs: disk.fs })
    expect(await marker.isApplied()).toBe(false)
    await marker.markApplied()
    expect(await marker.isApplied()).toBe(true)
    expect(JSON.parse(disk.files.get(MARKER) ?? '')).toEqual({ version: 1, defaultApplied: true })
  })

  it('survives a restart (a new marker over the same file)', async () => {
    const disk = fakeFs()
    await createLoginItemDefaultMarker({ filePath: MARKER, fs: disk.fs }).markApplied()
    expect(await createLoginItemDefaultMarker({ filePath: MARKER, fs: disk.fs }).isApplied()).toBe(
      true
    )
  })

  it("counts an unreadable or corrupt marker as applied, so the user's choice is never overwritten", async () => {
    const unreadable = fakeFs({}, Object.assign(new Error('EACCES'), { code: 'EACCES' }))
    expect(
      await createLoginItemDefaultMarker({ filePath: MARKER, fs: unreadable.fs }).isApplied()
    ).toBe(true)
    const corrupt = fakeFs({ [MARKER]: '{not json' })
    expect(
      await createLoginItemDefaultMarker({ filePath: MARKER, fs: corrupt.fs }).isApplied()
    ).toBe(true)
  })
})
