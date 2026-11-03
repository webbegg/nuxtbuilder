import { defineDesktopMain, type DesktopMainRegister } from '@nuxtbuilder/kit/main'
import { ALERT_ROUTE, CHANNELS, type AlertData } from './alert'
import { devSeedMeetings } from './dev-seed'
import { isDue, type Meeting } from './meetings'
import { registerGoogleSession, type GoogleClient } from './session'

export interface GoogleCalendarMainOptions {
  /** The meeting set. A local, in-memory list until Google Calendar sync fills it. */
  meetings: readonly Meeting[]
  /** The clock, in milliseconds since the epoch. */
  now?: () => number
  /** The Google OAuth client; without one, sign-in is not possible. */
  google?: GoogleClient
  /** Reaches Google's token and revoke endpoints. */
  fetch?: typeof fetch
}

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
 * The plugin's main module: lists every due meeting in the plugin's single alert window,
 * at start and on resume. Join opens a listed meeting's video link and marks it handled;
 * Dismiss marks every listed meeting handled and closes the alert. A handled meeting
 * does not alert again.
 */
export function createGoogleCalendarMain({
  meetings,
  now = Date.now,
  google,
  fetch = globalThis.fetch
}: GoogleCalendarMainOptions): DesktopMainRegister {
  return defineDesktopMain(({ handle, onStart, onResume, alerts, openExternal, ...ctx }) => {
    const handled = new Set<string>()
    let listed: Meeting[] = []

    /** Shows every due meeting: opens (or updates) the alert, or closes an emptied one. */
    const refresh = (): void => {
      const wasListed = listed.length > 0
      listed = meetings.filter((meeting) => isDue(meeting, now(), handled))
      if (listed.length > 0) alerts.open(ALERT_ROUTE, toAlertData(listed))
      else if (wasListed) alerts.close()
    }

    const markHandled = (handledNow: readonly Meeting[]): void => {
      for (const meeting of handledNow) handled.add(meeting.id)
      listed = listed.filter((meeting) => !handled.has(meeting.id))
    }

    onStart(refresh)
    onResume(refresh)

    handle(CHANNELS.alert, () => toAlertData(listed))

    handle(CHANNELS.join, async (_event, id) => {
      // The id comes from the renderer: only a listed meeting with a video link joins.
      const meeting = listed.find((candidate) => candidate.id === id)
      if (!meeting?.videoUrl) {
        throw new Error(`Plugin "google-calendar" cannot join ${JSON.stringify(id)}: it is not a listed meeting with a video link.`)
      }
      // Marked handled only once the browser opened, so a failure leaves Join available.
      await openExternal(meeting.videoUrl)
      markHandled([meeting])
      if (listed.length > 0) alerts.update(toAlertData(listed))
      else alerts.close()
    })

    handle(CHANNELS.dismiss, () => {
      markHandled(listed)
      alerts.close()
    })

    registerGoogleSession({ handle, onStart, onResume, ...ctx }, { client: google, fetch, now })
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
  meetings: seeded ? devSeedMeetings(Date.now()) : [],
  google: clientId ? { clientId, ...(clientSecret ? { clientSecret } : {}) } : undefined
})
