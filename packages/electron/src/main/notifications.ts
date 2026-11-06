import { dirname } from 'node:path'

/** The part of Electron's `Notification` the host uses. */
export interface NotificationLike {
  on(event: 'click' | 'close', listener: () => void): void
  show(): void
}

/** A notification to show; `onClick` already handles its own failures. */
export interface HostNotification {
  title: string
  body?: string
  onClick?: () => void
}

export interface NotificationsFs {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, data: string, encoding: 'utf8'): Promise<void>
  rename(from: string, to: string): Promise<void>
  mkdir(path: string, options: { recursive: true }): Promise<unknown>
}

export interface NotificationsOptions<E> {
  /** Where the "Desktop notifications" switch is saved, such as `<userData>/notifications.json`. */
  filePath: string
  fs: NotificationsFs
  /** Throws when the IPC sender is not trusted. */
  guard: (event: E) => void
  /** Whether the system can show notifications (Electron's `Notification.isSupported`). */
  isSupported: () => boolean
  /** Creates an OS notification (Electron's `new Notification(options)`). */
  create: (options: { title: string; body?: string }) => NotificationLike
  log?: { warn(...args: unknown[]): void }
}

export interface Notifications<E> {
  /** Reads the saved switch; on when nothing (or nothing readable) was saved. */
  load(): Promise<void>
  /** `desktop:get-notifications-enabled`: whether the switch is on. */
  get(event: E): Promise<boolean>
  /** `desktop:set-notifications-enabled`: saves the switch and reports it. */
  set(event: E, payload: unknown): Promise<boolean>
  /** Shows a notification; `false`, showing nothing, when the switch is off or unsupported. */
  show(notification: HostNotification): boolean
}

const FILE_VERSION = 1

/**
 * The host-owned "Desktop notifications" switch (Settings → Notifications) and the OS
 * notifications plugins show through `ctx.notify`. Electron-free: the host passes in
 * Electron's `Notification`.
 */
export function createNotifications<E>({
  filePath,
  fs,
  guard,
  isSupported,
  create,
  log = console
}: NotificationsOptions<E>): Notifications<E> {
  const tmpPath = `${filePath}.tmp`
  let enabled = true
  let queue: Promise<unknown> = Promise.resolve()
  // Electron drops the click handler of a notification that is garbage collected, so keep
  // each one referenced until it is clicked or closed.
  const shown = new Set<NotificationLike>()

  async function load(): Promise<void> {
    let text: string
    try {
      text = await fs.readFile(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') {
        log.warn('[notifications] could not read the saved switch, using on', error)
      }
      return
    }
    try {
      const saved: unknown = JSON.parse(text)
      const value = (saved as { enabled?: unknown } | null)?.enabled
      if (typeof value === 'boolean') enabled = value
    } catch (error) {
      log.warn('[notifications] the saved switch is not valid JSON, using on', error)
    }
  }

  async function write(value: boolean): Promise<boolean> {
    await fs.mkdir(dirname(filePath), { recursive: true })
    await fs.writeFile(tmpPath, JSON.stringify({ version: FILE_VERSION, enabled: value }), 'utf8')
    await fs.rename(tmpPath, filePath)
    enabled = value
    return value
  }

  return {
    load,
    async get(event) {
      guard(event)
      return enabled
    },
    async set(event, payload) {
      guard(event)
      if (typeof payload !== 'boolean') throw new Error('Invalid notifications value')
      const run = queue.then(() => write(payload))
      queue = run.catch(() => undefined)
      return run
    },
    show({ title, body, onClick }) {
      if (!enabled || !isSupported()) return false
      const notification = create(body === undefined ? { title } : { title, body })
      shown.add(notification)
      notification.on('click', () => {
        shown.delete(notification)
        onClick?.()
      })
      notification.on('close', () => shown.delete(notification))
      notification.show()
      return true
    }
  }
}
