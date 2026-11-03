import { defineDesktopMain, type DesktopMainRegister } from '@nuxtbuilder/kit/main'
import { ALERT_ROUTE, CHANNELS, type AlertData } from './alert'
import { watchClockChanges } from './clock'
import { devSeedMeetings } from './dev-seed'
import { createHandledMeetings } from './handled'
import {
  createMeetingSet,
  isDue,
  nextChangeAt,
  type Meeting,
  type MeetingSet
} from './meetings'
import { registerGoogleSession, type GoogleClient } from './session'
import { createCalendarSync, type CalendarSync } from './sync'
import { createTrayParts } from './tray'

/** Timer functions, injected so tests can run on a fake clock. */
export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(timer: unknown): void
}

export interface GoogleCalendarMainOptions {
  /**
   * Alerts on these meetings instead of syncing them from Google Calendar: a fixed list, or a
   * `MeetingSet` whose every change re-plans the alerts. For the dev seed and tests; without
   * it, the meetings come from the signed-in account's primary calendar.
   */
  meetings?: readonly Meeting[] | MeetingSet
  /** The wall clock, in milliseconds since the epoch. */
  now?: () => number
  /** Runs the one timer that wakes the plugin at its next alert time. */
  timers?: Timers
  /**
   * Calls `onChange` whenever the wall clock or the time zone changes, until the returned
   * function is called. Defaults to `watchClockChanges` (see `clock.ts`).
   */
  watchClock?: (onChange: () => void) => () => void
  /** Where failures (saving handled meetings, syncing, signing in from the tray) are reported. */
  log?: Pick<Console, 'error'>
  /** The Google OAuth client; without one, sign-in is not possible. */
  google?: GoogleClient
  /** Reaches Google's token, revoke and calendar endpoints. */
  fetch?: typeof fetch
  /**
   * How the tray shows the next meeting's start time; `now` is the current time. Defaults to
   * the system's locale and time zone, with the weekday when it is not today.
   */
  formatTime?: (at: number, now: number) => string
}

/** The longest delay `setTimeout` accepts; a later alert time is planned again on the way. */
const MAX_TIMER_MS = 2 ** 31 - 1

const nodeTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
}

const isMeetingSet = (meetings: readonly Meeting[] | MeetingSet): meetings is MeetingSet =>
  !Array.isArray(meetings)

const earliest = (...times: (number | undefined)[]): number | undefined =>
  times.reduce<number | undefined>(
    (min, time) => (time !== undefined && (min === undefined || time < min) ? time : min),
    undefined
  )

/** The start time in the system's locale and time zone, with the weekday when not today. */
const formatLocalTime = (at: number, now: number): string => {
  const today = new Date(at).toDateString() === new Date(now).toDateString()
  return new Intl.DateTimeFormat(undefined, {
    ...(today ? {} : { weekday: 'short' }),
    hour: 'numeric',
    minute: '2-digit'
  }).format(at)
}

/** The meeting that starts next after `now`, if any. */
const nextMeeting = (meetings: readonly Meeting[], now: number): Meeting | undefined =>
  meetings.reduce<Meeting | undefined>(
    (next, meeting) =>
      meeting.start > now && (next === undefined || meeting.start < next.start) ? meeting : next,
    undefined
  )

const toAlertData = (meetings: readonly Meeting[]): AlertData => ({
  meetings: meetings.map(({ id, title, start, organizer, videoUrl }) => ({
    id,
    title,
    start,
    organizer,
    joinable: videoUrl !== undefined
  }))
})

/**
 * The plugin's main module. Once signed in to Google, it syncs the primary calendar into its
 * meeting set (see `sync.ts`), unless `meetings` were given, and shows the next meeting in
 * the tray, in the plugin's tray group shared with the session's "Sign in to Google…".
 * It lists every due meeting in the plugin's single alert window.
 * Alert times come from the meetings' absolute start times and are re-planned at start,
 * on every meeting set change, on wake from sleep and on clock or time zone changes; one
 * timer, replaced by every plan, wakes the plugin at the next alert time or meeting end.
 * Join opens a listed meeting's video link and marks it handled; Dismiss marks every
 * listed meeting handled and closes the alert. Handled meetings are persisted in the
 * plugin's storage until they end, so they do not alert again, even after a restart.
 */
export function createGoogleCalendarMain({
  meetings: source,
  now = Date.now,
  timers = nodeTimers,
  watchClock = watchClockChanges,
  log = console,
  google,
  fetch = globalThis.fetch,
  formatTime = formatLocalTime
}: GoogleCalendarMainOptions): DesktopMainRegister {
  return defineDesktopMain(({ handle, onStart, onStop, onResume, alerts, openExternal, storage, tray, ...ctx }) => {
    // One tray group, two parts: the session's sign-in item, then the next meeting.
    const trayParts = createTrayParts(tray)
    const sessionTray = trayParts.part()
    const nextMeetingTray = trayParts.part()
    /** The next meeting's tray label, or `undefined` when it shows none. */
    let nextLabel: string | undefined
    const handled = createHandledMeetings(storage, log)
    let meetingSet: MeetingSet
    /** Google Calendar sync, unless the meetings were given; it starts once signed in. */
    let sync: CalendarSync | undefined
    if (source === undefined) {
      const synced = createMeetingSet()
      meetingSet = synced
      sync = createCalendarSync({
        meetings: synced,
        accessToken: (options) => session.accessToken(options),
        storage,
        fetch,
        now,
        timers,
        log
      })
    } else {
      meetingSet = isMeetingSet(source) ? source : createMeetingSet(source)
    }
    let listed: Meeting[] = []
    /** What the open alert shows (as JSON), or `undefined` when no alert is open. */
    let shown: string | undefined
    let timer: unknown
    let running = false
    /** Stops watching the clock and the meeting set. */
    let unwatch: (() => void)[] = []

    /** Lists `next` in the alert: opens it, sends it changed data, or closes it when empty. */
    const show = (next: Meeting[]): void => {
      listed = next
      const data = toAlertData(next)
      const key = JSON.stringify(data)
      if (next.length === 0) {
        if (shown !== undefined) alerts.close()
        shown = undefined
      } else if (shown === undefined) {
        alerts.open(ALERT_ROUTE, data)
        shown = key
      } else if (key !== shown) {
        alerts.update(data)
        shown = key
      }
    }

    /**
     * Re-plans from the wall clock: shows what is due now, then sets one timer for the
     * next moment the alert changes. The timer is never trusted for long: every plan
     * replaces it.
     */
    const plan = (): void => {
      cancelTimer()
      if (!running) return
      const at = now()
      const meetings = meetingSet.current()
      handled.prune(meetings, at)
      show(meetings.filter((meeting) => isDue(meeting, at, handled.has)))
      const upcoming = nextMeeting(meetings, at)
      showNext(upcoming, at)
      const next = earliest(
        nextChangeAt(meetings, at, handled.has),
        handled.nextEnd(at),
        upcoming?.start
      )
      if (next !== undefined) timer = timers.setTimeout(plan, Math.min(next - at, MAX_TIMER_MS))
    }

    /** Shows `meeting` as the next one in the tray, or nothing. */
    const showNext = (meeting: Meeting | undefined, at: number): void => {
      const label = meeting && `Next: ${meeting.title} at ${formatTime(meeting.start, at)}`
      if (label === nextLabel) return
      nextLabel = label
      if (label === undefined) nextMeetingTray.clear()
      else nextMeetingTray.set([{ label, enabled: false, click: () => {} }])
    }

    const cancelTimer = (): void => {
      if (timer !== undefined) timers.clearTimeout(timer)
      timer = undefined
    }

    const markHandled = async (handledNow: readonly Meeting[]): Promise<void> => {
      const saved = handled.add(handledNow)
      plan()
      await saved
    }

    onStart(async () => {
      // Before the session's start hook, which starts syncing once it finds a stored session.
      await Promise.all([handled.load(), sync?.load()])
      running = true
      unwatch = [watchClock(plan), meetingSet.onChange(plan)]
      plan()
    })
    onResume(plan)
    onStop(async () => {
      running = false
      cancelTimer()
      for (const stop of unwatch) stop()
      unwatch = []
      await handled.settled()
    })

    handle(CHANNELS.alert, () => toAlertData(listed))

    handle(CHANNELS.join, async (_event, id) => {
      // The id comes from the renderer: only a listed meeting with a video link joins.
      const meeting = listed.find((candidate) => candidate.id === id)
      if (!meeting?.videoUrl) {
        throw new Error(`Plugin "google-calendar" cannot join ${JSON.stringify(id)}: it is not a listed meeting with a video link.`)
      }
      // Marked handled only once the browser opened, so a failure leaves Join available.
      await openExternal(meeting.videoUrl)
      await markHandled([meeting])
    })

    handle(CHANNELS.dismiss, async () => {
      await markHandled(listed)
    })

    const session = registerGoogleSession(
      { handle, onStart, onResume, tray: sessionTray, ...ctx },
      {
        client: google,
        fetch,
        now,
        log,
        onChange: ({ status }) => {
          if (status === 'signed-in') sync?.start()
          else if (status !== 'signing-in') sync?.reset()
        }
      }
    )
    if (sync) {
      const calendar = sync
      onResume(() => void calendar.sync())
      onStop(() => calendar.stop())
    }
  })
}

// Dev only: `import.meta.env.DEV` is replaced with `false` in a build, so the seed is not
// even part of a packaged app. Set GOOGLE_CALENDAR_DEV_SEED=1 with `pnpm dev` to see an alert.
const seeded = import.meta.env.DEV && process.env.GOOGLE_CALENDAR_DEV_SEED === '1'

// The OAuth client comes from the app's build environment (see apps/indaface/.env.example):
// Vite replaces these with the values set when the app was built, never read at runtime.
const clientId = import.meta.env.MAIN_VITE_GOOGLE_CLIENT_ID
const clientSecret = import.meta.env.MAIN_VITE_GOOGLE_CLIENT_SECRET

export default createGoogleCalendarMain({
  ...(seeded ? { meetings: devSeedMeetings(Date.now()) } : {}),
  google: clientId ? { clientId, ...(clientSecret ? { clientSecret } : {}) } : undefined
})
