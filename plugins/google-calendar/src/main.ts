import { z } from 'zod'
import {
  createTrayParts,
  defineAction,
  defineDesktopMain,
  nodeTimers,
  type DesktopMainRegister,
  type OAuthClient
} from '@nuxtbuilder/kit/main'
import { AGENDA_CHANNELS, isToday, todayAgenda, tomorrowAgenda } from './agenda'
import { ALERT_ROUTE, CHANNELS, SNOOZE_MINUTES, type AlertData } from './alert'
import { CALENDAR_CHANNELS, DEFAULT_SPECIAL_EVENTS } from './calendars'
import type { RuntimeDeps } from './deps'
import { devSeedMeetings } from './dev-seed'
import { createHandledMeetings } from './handled'
import {
  createMeetingSet,
  isDue,
  nextChangeAt,
  type Meeting,
  type MeetingSet
} from './meetings'
import { googleClientFrom } from './options'
import {
  DEFAULT_REMINDER_SETTINGS,
  REMINDER_CHANNELS,
  parseReminderSettings,
  reminderSettingsProblem,
  startsIn,
  type ReminderSettings
} from './reminders'
import { registerGoogleSession } from './session'
import { createCalendarSync, type CalendarSync } from './sync'

/** The runtime deps default to the real clock, timers, console and fetch. */
export interface GoogleCalendarMainOptions extends Partial<RuntimeDeps> {
  /**
   * Alerts on these meetings instead of syncing them from Google Calendar: a fixed list, or a
   * `MeetingSet` whose every change re-plans the alerts. For tests; without it, the meetings
   * come from the signed-in account's selected calendars, or from the development seed when the
   * framework seeds the plugin (`ctx.devSeed`).
   */
  meetings?: readonly Meeting[] | MeetingSet
  /** The Google OAuth client; without one, sign-in is not possible. */
  google?: OAuthClient
  /**
   * How the tray shows the next meeting's start time; `now` is the current time. Defaults to
   * the system's locale and time zone, with the weekday when it is not today.
   */
  formatTime?: (at: number, now: number) => string
}

/** The `storage` key of the `ReminderSettings`. */
const REMINDERS_KEY = 'reminders'

const MINUTE = 60_000

/** A meeting's notification, once per meeting and start time (a moved meeting reminds again). */
const reminderKey = (meeting: Meeting) => `${meeting.id}@${meeting.start}`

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
  meetings: meetings.map(({ id, title, start, end, organizer, videoUrl, links, calendarUrl, description, color }) => ({
    id,
    title,
    start,
    end,
    organizer,
    joinable: videoUrl !== undefined,
    links: (links ?? []).map((link) => link.label),
    calendarLink: calendarUrl !== undefined,
    ...(description === undefined ? {} : { description }),
    ...(color === undefined ? {} : { color })
  }))
})

/**
 * The plugin's main module. Once signed in to Google, it syncs the selected calendars into its
 * meeting set (see `sync.ts`), unless `meetings` were given or the framework seeds the plugin
 * (`NUXTBUILDER_DEV_SEED=google-calendar`, development only: then it alerts on the meetings
 * of `dev-seed.ts`), and shows the next meeting in the tray, in the plugin's tray group
 * shared with the session's "Sign in to Google…". It lists every due meeting in the plugin's single alert window.
 * Alert times come from the meetings' absolute start times and are re-planned at start,
 * on every meeting set change, on wake from sleep and on clock or time zone changes; one
 * timer, replaced by every plan, wakes the plugin at the next alert time or meeting end.
 * Join opens a listed meeting's video link and marks it handled; Dismiss marks every
 * listed meeting handled and closes the alert. Handled meetings are persisted in the
 * plugin's storage until they end, so they do not alert again, even after a restart.
 * Today's agenda (`AGENDA_CHANNELS`, for the app's Home page) lists today's events; its Join
 * opens one of them and marks it handled, as the alert's Join does. The calendar selection
 * (`CALENDAR_CHANNELS`, for Settings) lists the account's calendars and selects the ones whose
 * events alert and show in the agenda, and sets how Google's special events (out of office,
 * working location, focus time) show.
 */
export function createGoogleCalendarMain({
  meetings,
  now = Date.now,
  timers = nodeTimers,
  log = console,
  google,
  fetch = globalThis.fetch,
  formatTime = formatLocalTime
}: GoogleCalendarMainOptions): DesktopMainRegister {
  return defineDesktopMain(({ handle, onStart, onStop, onResume, onClockChange, alerts, openExternal, storage, tray, notify, ...ctx }) => {
    // One tray group, two parts: the session's sign-in item, then the next meeting.
    const trayParts = createTrayParts(tray)
    const sessionTray = trayParts.part()
    const nextMeetingTray = trayParts.part()
    /** The next meeting's tray label, or `undefined` when it shows none. */
    let nextLabel: string | undefined
    const handled = createHandledMeetings(storage, log)
    const source = meetings ?? (ctx.devSeed ? devSeedMeetings(now()) : undefined)
    let meetingSet: MeetingSet
    /** Google Calendar sync, unless the meetings were given; it starts once signed in. */
    let sync: CalendarSync | undefined
    if (source === undefined) {
      const synced = createMeetingSet()
      meetingSet = synced
      sync = createCalendarSync({
        meetings: synced,
        accessToken: (options) => session.accessToken(options),
        secrets: ctx.secrets,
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
    /** The sample meeting of the last test alert, until it ends. */
    let testMeeting: Meeting | undefined
    /** The meetings that alert: the meeting set's, and the test alert's. */
    const alerting = (): readonly Meeting[] => {
      const meetings = meetingSet.current()
      return testMeeting ? [...meetings, testMeeting] : meetings
    }
    /** What the open alert shows (as JSON), or `undefined` when no alert is open. */
    let shown: string | undefined
    let timer: unknown
    let running = false
    /** Stops watching the meeting set. */
    let unwatch: (() => void)[] = []
    /** The notification and alert lead from Settings → Notifications, read at start. */
    let reminders: ReminderSettings = DEFAULT_REMINDER_SETTINGS
    /** The meetings whose notification showed (`reminderKey`), while they are in the meeting set. */
    const reminded = new Set<string>()

    /** Lists `next` in the alert: opens it, sends it changed data, or closes it when empty. */
    const show = (next: Meeting[]): void => {
      listed = next
      const data = toAlertData(next)
      const key = JSON.stringify(data)
      if (next.length === 0) {
        if (shown !== undefined) alerts.close()
        shown = undefined
      } else if (shown === undefined) {
        alerts.open(ALERT_ROUTE, data, { fullscreen: true })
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
      if (testMeeting && at >= testMeeting.end) testMeeting = undefined
      const meetings = alerting()
      handled.prune(meetings, at)
      const lead = reminders.alertMinutes * MINUTE
      show(
        meetings
          .filter((meeting) => isDue(meeting, at, handled.quietUntil, lead))
          .sort((a, b) => a.start - b.start)
      )
      const upcoming = nextMeeting(meetingSet.current(), at)
      showNext(upcoming, at)
      const next = earliest(
        nextChangeAt(meetings, at, handled.quietUntil, lead),
        handled.nextExpiry(at),
        upcoming?.start,
        remind(at)
      )
      if (next !== undefined) timer = timers.setTimeout(plan, next - at)
    }

    /**
     * Shows the notification of each meeting whose notification time has come, once, unless it
     * started or is handled; answers the next notification time.
     */
    const remind = (at: number): number | undefined => {
      const current = meetingSet.current()
      const keys = new Set(current.map(reminderKey))
      for (const key of reminded) if (!keys.has(key)) reminded.delete(key)
      if (!reminders.notify) return undefined
      const lead = reminders.notifyMinutes * MINUTE
      let next: number | undefined
      for (const meeting of current) {
        const key = reminderKey(meeting)
        if (at >= meeting.start || reminded.has(key) || (handled.quietUntil(meeting) ?? -Infinity) >= meeting.start) continue
        const from = meeting.start - lead
        if (at < from) {
          next = earliest(next, from)
          continue
        }
        reminded.add(key)
        const url = meeting.videoUrl ?? meeting.calendarUrl
        notify({
          title: meeting.title,
          body: startsIn(meeting.start - at),
          // Joining from the notification is the alert's Join: the meeting is handled.
          onClick: url === undefined
            ? undefined
            : async () => {
              await openExternal(url)
              if (meeting.videoUrl !== undefined) await markHandled([meeting])
            }
        })
      }
      return next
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
      await Promise.all([handled.load(), sync?.load(), loadReminders()])
      running = true
      unwatch = [meetingSet.onChange(plan)]
      plan()
    })
    onResume(plan)
    onClockChange(plan)
    onStop(async () => {
      running = false
      cancelTimer()
      for (const stop of unwatch) stop()
      unwatch = []
      await handled.settled()
    })

    async function loadReminders(): Promise<void> {
      try {
        reminders = parseReminderSettings(await storage.get(REMINDERS_KEY))
      } catch (error) {
        log.error('[google-calendar] cannot read the reminder settings, using the defaults', error)
      }
    }

    handle(REMINDER_CHANNELS.settings, () => reminders)

    handle(REMINDER_CHANNELS.setSettings, async (_event, request) => {
      const problem = reminderSettingsProblem(request)
      if (problem !== undefined) throw new Error(`Plugin "google-calendar" cannot save the reminder settings: ${problem}`)
      const next = parseReminderSettings(request)
      await storage.set(REMINDERS_KEY, next)
      reminders = next
      plan()
      return next
    })

    handle(CHANNELS.alert, () => toAlertData(listed))

    handle(CHANNELS.join, async (_event, id, link) => {
      // The id and link index come from the renderer: only a listed meeting's own links open.
      const meeting = listed.find((candidate) => candidate.id === id)
      const url = link === undefined
        ? meeting?.videoUrl
        : Number.isInteger(link) ? meeting?.links?.[link as number]?.url : undefined
      if (url === undefined) {
        const what = link === undefined ? 'a video link' : `link ${JSON.stringify(link)}`
        throw new Error(`Plugin "google-calendar" cannot join ${JSON.stringify(id)}: it is not a listed meeting with ${what}.`)
      }
      // Marked handled only once the browser opened, so a failure leaves Join available.
      await openExternal(url)
      await markHandled([meeting!])
    })

    handle(CHANNELS.openCalendar, async (_event, id) => {
      const url = listed.find((candidate) => candidate.id === id)?.calendarUrl
      if (url === undefined) {
        throw new Error(`Plugin "google-calendar" cannot open the calendar page of ${JSON.stringify(id)}: it is not a listed meeting with one.`)
      }
      await openExternal(url)
    })

    /** The listed meeting with the id the renderer sent, or an error naming what failed. */
    const listedMeeting = (id: unknown, what: string): Meeting => {
      const meeting = listed.find((candidate) => candidate.id === id)
      if (!meeting) {
        throw new Error(`Plugin "google-calendar" cannot ${what} ${JSON.stringify(id)}: it is not a listed meeting.`)
      }
      return meeting
    }

    handle(CHANNELS.dismiss, async (_event, id) => {
      await markHandled([listedMeeting(id, 'handle')])
    })

    handle(CHANNELS.snooze, async (_event, id, snoozeFor) => {
      const meeting = listedMeeting(id, 'snooze')
      const at = now()
      let until: number
      if (snoozeFor === 'start') {
        if (at >= meeting.start) {
          throw new Error(`Plugin "google-calendar" cannot snooze ${JSON.stringify(id)} until it starts: it already started.`)
        }
        until = meeting.start
      } else if (snoozeFor === undefined) {
        throw new Error(`Plugin "google-calendar" cannot snooze ${JSON.stringify(id)}: no duration given; it snoozes for ${SNOOZE_MINUTES.join(', ')} minutes or until the start.`)
      } else if ((SNOOZE_MINUTES as readonly unknown[]).includes(snoozeFor)) {
        until = at + (snoozeFor as number) * 60_000
      } else {
        throw new Error(`Plugin "google-calendar" cannot snooze ${JSON.stringify(id)} for ${JSON.stringify(snoozeFor)}: it snoozes for ${SNOOZE_MINUTES.join(', ')} minutes or until the start.`)
      }
      const saved = handled.snooze(meeting, until)
      plan()
      await saved
    })

    handle(CHANNELS.test, () => {
      const at = now()
      testMeeting = {
        id: `test-${at}`,
        title: 'Test alert',
        start: at + 60_000,
        end: at + 16 * 60_000,
        organizer: 'Settings',
        description: 'A sample meeting, to see how alerts look. Choose OK to close it.'
      }
      plan()
    })

    /** Today's timed and all-day events: synced, or else the given meetings. */
    const knownEvents = () => sync?.events() ?? { timed: meetingSet.current(), allDay: [] }

    const agenda = (day: 'today' | 'tomorrow') => {
      const { timed, allDay } = knownEvents()
      return (day === 'today' ? todayAgenda : tomorrowAgenda)(timed, allDay, now())
    }

    handle(AGENDA_CHANNELS.today, () => agenda('today'))

    handle(AGENDA_CHANNELS.tomorrow, () => agenda('tomorrow'))

    // The same read for the assistant (kit ADR 0009).
    ctx.addAction(
      defineAction({
        name: 'agenda',
        title: 'Read my calendar',
        description:
          'The user\'s events of today (the default) or tomorrow, from the selected Google calendars: timed events with their start, end, status (finished, now, next, later) and video link, and all-day events.',
        input: z.object({
          day: z.enum(['today', 'tomorrow']).optional().describe('Which day: today (the default) or tomorrow.')
        }),
        readOnly: true,
        run: ({ day }) => agenda(day ?? 'today')
      })
    )

    handle(AGENDA_CHANNELS.join, async (_event, id) => {
      // The id comes from the renderer: only one of today's events with a video link joins.
      const at = now()
      const event = knownEvents().timed.find((candidate) => candidate.id === id && isToday(candidate, at))
      if (!event?.videoUrl) {
        throw new Error(`Plugin "google-calendar" cannot join ${JSON.stringify(id)}: it is not one of today's events with a video link.`)
      }
      await openExternal(event.videoUrl)
      // Skips its alert; an event that ended alerts no more anyway.
      const meeting = meetingSet.current().find((candidate) => candidate.id === event.id)
      if (meeting) await markHandled([meeting])
    })

    handle(CALENDAR_CHANNELS.calendars, async () => (sync ? await sync.calendars() : []))

    handle(CALENDAR_CHANNELS.select, async (_event, ids) => {
      if (!sync) {
        throw new Error('Plugin "google-calendar" cannot select calendars: it does not sync with Google Calendar.')
      }
      await sync.select(ids)
    })

    handle(CALENDAR_CHANNELS.specialEvents, () => (sync ? sync.specialEvents() : DEFAULT_SPECIAL_EVENTS))

    handle(CALENDAR_CHANNELS.setSpecialEvents, async (_event, value) => {
      if (!sync) {
        throw new Error('Plugin "google-calendar" cannot set special events: it does not sync with Google Calendar.')
      }
      await sync.setSpecialEvents(value)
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

// The OAuth client comes from the plugin options the app sets in its `nuxt.config`
// (`googleCalendar.clientId` and `clientSecret`), written into the main bundle only.
export default defineDesktopMain((ctx) =>
  createGoogleCalendarMain({ google: googleClientFrom(ctx.options) })(ctx)
)
