import { describe, expect, it, vi } from 'vitest'
import { createNotifications, type NotificationLike, type NotificationsFs } from './notifications'

const EVENT = { id: 'event' }
const FILE = '/user-data/notifications.json'

class FakeNotification implements NotificationLike {
  shown = false
  private listeners = new Map<string, () => void>()
  constructor(readonly options: { title: string; body?: string }) {}
  on(event: 'click' | 'close', listener: () => void): void {
    this.listeners.set(event, listener)
  }
  show(): void {
    this.shown = true
  }
  emit(event: 'click' | 'close'): void {
    this.listeners.get(event)?.()
  }
}

function memoryFs(
  files: Record<string, string> = {}
): NotificationsFs & { files: Record<string, string> } {
  return {
    files,
    readFile: vi.fn(async (path: string) => {
      if (!(path in files)) throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      return files[path]
    }),
    writeFile: vi.fn(async (path: string, data: string) => void (files[path] = data)),
    rename: vi.fn(async (from: string, to: string) => {
      files[to] = files[from]
      delete files[from]
    }),
    mkdir: vi.fn(async () => undefined)
  }
}

interface Setup {
  notifications: ReturnType<typeof createNotifications<typeof EVENT>>
  fs: ReturnType<typeof memoryFs>
  created: FakeNotification[]
  log: { warn: ReturnType<typeof vi.fn> }
  guard: () => void
}

function setup(
  options: { files?: Record<string, string>; trusted?: boolean; supported?: boolean } = {}
): Setup {
  const { trusted = true, supported = true } = options
  const fs = memoryFs(options.files)
  const created: FakeNotification[] = []
  const log = { warn: vi.fn() }
  const guard = vi.fn((): void => {
    if (!trusted) throw new Error('Untrusted IPC sender')
  })
  const notifications = createNotifications<typeof EVENT>({
    filePath: FILE,
    fs,
    guard,
    isSupported: () => supported,
    create: (notificationOptions) => {
      const notification = new FakeNotification(notificationOptions)
      created.push(notification)
      return notification
    },
    log
  })
  return { notifications, fs, created, log, guard }
}

describe('notifications: the Settings switch', () => {
  it('is on when nothing was saved', async () => {
    const { notifications } = setup()
    await notifications.load()
    await expect(notifications.get(EVENT)).resolves.toBe(true)
  })

  it('loads the saved choice', async () => {
    const { notifications } = setup({
      files: { [FILE]: JSON.stringify({ version: 1, enabled: false }) }
    })
    await notifications.load()
    await expect(notifications.get(EVENT)).resolves.toBe(false)
  })

  it('stays on, with a warning, when the saved file cannot be read as JSON', async () => {
    const { notifications, log } = setup({ files: { [FILE]: '{not json' } })
    await notifications.load()
    await expect(notifications.get(EVENT)).resolves.toBe(true)
    expect(log.warn).toHaveBeenCalled()
  })

  it('saves the new choice through a temporary file and reports it', async () => {
    const { notifications, fs } = setup()
    await notifications.load()
    await expect(notifications.set(EVENT, false)).resolves.toBe(false)

    expect(JSON.parse(fs.files[FILE])).toEqual({ version: 1, enabled: false })
    expect(fs.rename).toHaveBeenCalledWith(`${FILE}.tmp`, FILE)
    await expect(notifications.get(EVENT)).resolves.toBe(false)
  })

  it('rejects a value that is not a boolean, saving nothing', async () => {
    const { notifications, fs } = setup()
    await notifications.load()
    await expect(notifications.set(EVENT, 'off')).rejects.toThrow('Invalid notifications value')
    expect(fs.writeFile).not.toHaveBeenCalled()
    await expect(notifications.get(EVENT)).resolves.toBe(true)
  })

  it('rejects an untrusted sender on get and set, saving nothing', async () => {
    const { notifications, fs } = setup({ trusted: false })
    await notifications.load()
    await expect(notifications.get(EVENT)).rejects.toThrow('Untrusted IPC sender')
    await expect(notifications.set(EVENT, false)).rejects.toThrow('Untrusted IPC sender')
    expect(fs.writeFile).not.toHaveBeenCalled()
  })

  it('keeps the previous choice when saving fails', async () => {
    const { notifications, fs } = setup()
    await notifications.load()
    vi.mocked(fs.rename).mockRejectedValueOnce(new Error('read-only disk'))
    await expect(notifications.set(EVENT, false)).rejects.toThrow('read-only disk')
    await expect(notifications.get(EVENT)).resolves.toBe(true)
  })
})

describe('notifications: showing one', () => {
  it('shows an OS notification with the title and body and reports it shown', async () => {
    const { notifications, created } = setup()
    await notifications.load()
    expect(notifications.show({ title: 'New ticket', body: 'ABC-1' })).toBe(true)

    expect(created).toHaveLength(1)
    expect(created[0].options).toEqual({ title: 'New ticket', body: 'ABC-1' })
    expect(created[0].shown).toBe(true)
  })

  it('runs the click handler when the user clicks the notification', async () => {
    const { notifications, created } = setup()
    await notifications.load()
    const onClick = vi.fn()
    notifications.show({ title: 'Standup', onClick })

    created[0].emit('click')
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('shows nothing once the switch is off', async () => {
    const { notifications, created } = setup()
    await notifications.load()
    await notifications.set(EVENT, false)

    expect(notifications.show({ title: 'Ignored' })).toBe(false)
    expect(created).toEqual([])
  })

  it('shows nothing when the system cannot show notifications', async () => {
    const { notifications, created } = setup({ supported: false })
    await notifications.load()
    expect(notifications.show({ title: 'Ignored' })).toBe(false)
    expect(created).toEqual([])
  })
})
