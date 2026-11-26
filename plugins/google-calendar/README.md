# @nuxtbuilder/plugin-google-calendar

Meeting alerts for the app that installs this plugin: one minute before a meeting starts (or the lead chosen in
Settings → Notifications), an always-on-top alert lists
every due meeting, with Join, OK and Snooze. It signs in to Google through the system browser and
syncs the meetings from the account's selected calendars; the tray shows the next one. It also
offers a day dashboard of today's and tomorrow's agenda, `<GoogleCalendarAgenda>`, for an app
page such as Indaface's Home.

| Part | Where |
| --- | --- |
| Main module: planning the alert, Join, OK and Snooze, the next meeting in the tray | `src/main.ts` |
| A meeting, the meeting set, the "due" rule and the next alert time | `src/meetings.ts` |
| Google Calendar sync: full and incremental syncs, when they run, what is stored | `src/sync.ts` |
| Which Calendar events are meetings, and their Join link | `src/events.ts` |
| Today's agenda: its channels, which events are today's, finished, now and next | `src/agenda.ts` |
| How the dashboard lays out a day: bands, lanes, the Now / Next card, the day at a glance, the greeting | `src/day-view.ts` |
| `<GoogleCalendarAgenda>`: the day dashboard, or a sign-in prompt | `src/runtime/components/Agenda.vue` |
| Its Now / Next card, day at a glance and hour grid | `src/runtime/agenda/` |
| The plugin's one tray group, shared by the session item and the next meeting | `src/main.ts` (kit: `createTrayParts`) |
| Handled (joined, OK'd or snoozed) meetings, persisted until they end | `src/handled.ts` |
| Route, channels and the data the alert page gets | `src/alert.ts` |
| Google session: Google's endpoints and scopes, the account email, revoking at Google, the tray item | `src/session.ts` (kit: `createOAuthSession`) |
| The account Settings shows, and its channels | `src/account.ts` |
| The account's calendars and the selection, and their channels | `src/calendars.ts` |
| Settings → General section: the account with Sign in or Sign out, its calendars to select, how special events show and Test alert | `src/runtime/settings/GeneralSection.vue` |
| Meeting reminders: the notification and alert lead settings, their channels and parser | `src/reminders.ts` |
| Settings → Notifications section: the meeting notification switch and minutes, and the fullscreen alert lead | `src/runtime/settings/NotificationsSection.vue` |
| Alert page `/google-calendar/alert`, without the app shell | `src/runtime/pages/alert.vue` |
| Wiring (page, settings section, components, main entry, channels) | `src/module.ts` |

## Behavior

- A meeting is due from one minute before its start (the alert lead, see Meeting reminders) until its end, unless it was joined, OK'd
  or is snoozed. Every due meeting is listed in the plugin's single alert window, a fullscreen
  overlay (`{ fullscreen: true }`) over a blurred view of the desktop, in the selected theme's
  colors. It shows one meeting at a time, earliest first, with a "1 of 2" pager: the clock, the
  title with its event or calendar color, the time range, a countdown ("The event will start in
  56 seconds"), its notes as plain text, Open in Google Calendar, Join (with the other links in a
  dropdown), OK and Snooze ("1 minute", "5 minutes", "Until Event" before the start, and 10, 15 or
  30 minutes under the more button). The alert opens (`alerts.open`) when the first meeting becomes
  due, a meeting that becomes due while it is open is added to it (`alerts.update`), a meeting
  that ends leaves it, and an empty alert closes.
- **Join** (`plugin:google-calendar:join`, with a meeting id) opens that meeting's video link in
  the browser and marks it handled. With a link index as well, it opens that one of the meeting's
  other `https:` links (other conference entry points, a link in the location), which the page
  lists by label only. The alert keeps the other meetings, or closes when none is left. Only a
  listed meeting's own links open; no URL reaches the page. If the browser cannot be opened,
  nothing changes.
- **Open in Google Calendar** (`plugin:google-calendar:open-calendar`, with a meeting id) opens
  the event's Google Calendar page in the browser.
- **OK** (`plugin:google-calendar:dismiss`, with a meeting id) marks that listed meeting handled.
- **Snooze** (`plugin:google-calendar:snooze`, with a meeting id and `1`, `5`, `10`, `15` or `30`
  minutes, or `'start'`) hides that listed meeting and alerts it again once the time is up.
  `'start'` (Until Event) is only accepted before the meeting starts. A snooze that reaches the
  meeting's end handles it.
- **Test alert** (Settings → General → Meeting alerts, `plugin:google-calendar:test`), signed in
  or not, lists a sample meeting "Test alert" starting in one minute, with notes and no links,
  so the alert opens right away. It is kept in memory only, until its end 15 minutes after its
  start, and never shows in the tray or the agenda; OK and Snooze work on it as on a meeting.
  Each press lists a new one in place of the last.
- `plugin:google-calendar:alert` answers the page with what the alert lists.

## Today's agenda

`<GoogleCalendarAgenda>` (from `src/runtime/components`, so the app renders it in its own page)
is a day dashboard in the system's time zone. "Regular" events below are the ones that are not
Google's special events (out of office, working location, focus time).

- **Now / Next card**: the regular event under way (with how long until it ends and a progress
  bar), or else the next one (with how long until it starts), its time and organizer, and a big
  **Join** when it has a video link. Other events under way, or starting with it, are listed
  alongside; else the one after it ("Then … at …"). Once today's regular events are over, or on a
  day without any, it says "Take a breath" and how tomorrow starts.
- **Day at a glance**: the regular events, their time (overlaps merged), the free time left (free
  blocks of 30 minutes or more between 9:00 and 18:00, from now on; special events are not free),
  a day bar from 8 to 20 with now marked, and the free blocks. Once today's regular events are
  over (on a day with only special events, once those are), it shows tomorrow.
  A page can put its own card there instead with the `glance` slot
  (`<GoogleCalendarAgenda><template #glance>…</template></GoogleCalendarAgenda>`); Indaface shows
  its Jira tickets. That card still shows, below the sign-in card, while the account is signed out
  or today's events fail to load.
- **Hour grid** with a Today / Tomorrow toggle: an event's height follows its length, overlapping
  events sit side by side, and a red line marks now. Ended events are dimmed, the ones under way
  outlined, special ones within the day muted; Join is on today's events that have not ended.
  All-day events, and special events that start before the day or end after it, are bands above
  the grid ("Out of office · from 18:00", "until 9:30"; the same title and span merge as "×2").
  Once today's regular events are over (on a day with only special events, once those are), it
  shows Tomorrow on its own; the toggle still switches, and a tab picked by hand resets at midnight.
  If tomorrow's agenda fails to load, today still shows, without the Tomorrow tab.
  A page can draw over the grid with the `grid-overlay` slot, which gets the day shown (`day`) and
  its free blocks (`spots`: `FreeSpot[]` from `day-view`, the day at a glance's free blocks with
  their `top` and `height` in pixels, each starting below a short event drawn taller than its
  time). Indaface's planner draws its drop targets there.
- `greeting(now)` (export `@nuxtbuilder/plugin-google-calendar/day-view`) gives the greeting for the
  time of day, which Indaface's Home shows in its bar with the date: Good morning (5:00–12:00), Good
  afternoon (12:00–18:00), else Have a wonderful evening.
- Signed out, signing in or unconfigured, it shows a sign-in prompt, as Settings → General does;
  a failed load shows its error. Declined and cancelled events are not listed.

- `plugin:google-calendar:today` answers today's events (`TodayAgenda` in `src/agenda.ts`): the
  synced ones, ended ones of today included, or the given or seeded meetings when it does not
  sync. A timed event that overlaps today counts; an all-day event counts on each of its days.
  Google's special events (out of office, working location, focus time) carry `special: true`.
- `plugin:google-calendar:tomorrow` answers tomorrow's events the same way (the local day after
  today, a 25-hour or 23-hour day included). None of them is Next. The sync already holds them: it
  lists seven days ahead.
- `plugin:google-calendar:join-event` (with an event id) opens the video link of one of today's
  events and marks it handled, so it no longer alerts, or leaves an open alert, as the alert's
  Join does. Only one of today's events with a video link can be joined; the link never reaches
  the page.
- Pushes reach only the plugin's own pages (`/google-calendar/...`), so the component reads by
  invoke: on mount, on window focus and every 30 seconds, which also moves the marks along.

## Actions for the assistant

The assistant panel's chat can run these (kit ADR 0009). They only read, so they run without an
approval card.

| Action | What it answers |
| --- | --- |
| `agenda` | Today's agenda (the default), or tomorrow's with `{ day: 'tomorrow' }` |

## Timing

Alert times come from the meetings' absolute start times (UTC) minus 60 seconds, never from a
countdown. The plugin re-plans at start, after every change to the meeting set, on wake from sleep
(`onResume`) and when the wall clock or the time zone changes (`onClockChange`). Each plan reads the wall clock,
shows what is due, and sets one timer for the next moment the alert changes (an alert time or the
end of a listed or handled meeting); the next plan replaces it, so no timer is trusted across sleep
or a clock change. After waking, every meeting whose alert time passed during sleep and that has
not ended is listed; meetings that ended during sleep are not.

The host notices a clock or time zone change and runs `onClockChange` (see the kit README). A time
zone change never moves an alert time, which is absolute, but it is re-planned all the same. The
timer is the kit's timer seam (`nodeTimers`), so an alert time more than about 24.8 days ahead is
not fired at once.

The meeting set is a `MeetingSet` (`createMeetingSet` in `src/meetings.ts`): Google Calendar sync
calls `replace` with the meetings it fetched, and the main module re-plans on each change. A
meeting added, moved or removed is planned again: a moved or renamed meeting is updated in an open
alert, or leaves it if it is no longer due and alerts at its new time; a cancelled or no longer
qualifying meeting leaves it, and an empty alert closes.

## Google Calendar sync

Sync (`src/sync.ts`) reads each selected calendar with the Calendar API v3 `events.list`
(`https://www.googleapis.com/calendar/v3/calendars/<calendar id>/events`, `singleEvents=true`, so
each occurrence of a recurring event is its own event), with the session's access token.

- **Calendars.** A full sync first lists the account's calendars (`calendarList.list`,
  `https://www.googleapis.com/calendar/v3/users/me/calendarList`, `minAccessRole=reader`, so
  calendars shared as free/busy only are left out), through every page. The selected calendars
  are the ones ticked in Google Calendar (`selected`), until the user selects others in
  Settings → General; from then on that selection holds, until sign-out. Linked calendars, such
  as a work account's, are listed like any other. The `calendar.readonly` scope covers them: no
  new sign-in is needed.
- **Selection** (Settings → General → Calendars, one checkbox per calendar, the primary one
  first, then by name):
  - `plugin:google-calendar:calendars` answers the calendars (`CalendarChoice[]` in
    `src/calendars.ts`): each one's id, name (the one the user set, else Google's), whether it is
    the primary one and whether it is selected. It lists them from Google again, so a calendar
    ticked in Google Calendar since then syncs at once. Offline, it answers the ones last listed.
  - `plugin:google-calendar:select-calendars` (with a list of calendar ids) selects them. The
    meetings of a calendar no longer selected stop alerting at once, and a newly selected one
    syncs at once. Anything but a list of the account's calendar ids is refused, and so is any
    selection before Google has listed the calendars (right after an upgrade from a sync stored
    before calendars were selected, while offline): Settings then shows no calendars.
- **Merged.** Alerts and today's agenda show the events of every selected calendar. An event in
  two of them (an invitation on both the primary and the work calendar) shows and alerts once.
  Each calendar's own copy decides "declined by me", so a work meeting declined from the work
  account stays hidden.
- **Special events** (Google's out of office, working location and focus time, by `eventType`;
  Settings → General → "Out of office, working location and focus time"):
  - **Show in agenda only** (`agenda`, the default) lists them in today's agenda, without alerts.
  - **Show and alert** (`alert`) treats them like any other event.
  - **Hide** (`hide`) leaves them out of both.
  - `plugin:google-calendar:special-events` answers the setting and
    `plugin:google-calendar:set-special-events` (with `hide`, `agenda` or `alert`) sets it; it
    applies at once, without syncing again. Anything else is refused. It is a preference, not
    account data: it is saved in plain storage (key `special-events`) and kept across sign-out.

- **Window.** A full sync lists the events from the start of the local day, for today's agenda,
  to **7 days** ahead of now (`timeMin` and `timeMax`),
  through every page, and keeps the `nextSyncToken` of the last page. Later syncs send that
  `syncToken` instead (Google refuses it together with `timeMin`/`timeMax`) and apply only what
  changed. Incremental syncs cannot move the window, so a full sync runs again once a day: an
  event beyond the window that never changes enters at the latest 6 days before it starts. An
  event beyond the window that changes reaches the plugin through an incremental sync anyway and
  is kept.
- **When.** Only while signed in: at start once the stored session is found, or right after
  sign-in; then every 90 seconds (counted after each sync ends), and at once on wake from sleep.
  A sync under way is shared, never run twice.
- **410 GONE** (a calendar's sync token is no longer valid) lists that calendar's window again at
  once.
- **401** (Google no longer accepts the access token, even one not yet expired) refreshes the
  access token and runs the sync once more with the new one. A second 401 fails the sync; a
  refresh that finds the session revoked signs out, so the tray asks to sign in again.
- **Failures.** A network error, an HTTP error, a request taking over 30 seconds, a failing later
  page or no access token changes nothing: the last known meetings stay and the next tick tries
  again. A calendar applies only once every page arrived. When one selected calendar fails with
  an HTTP error (`[google-calendar] cannot sync the calendar "<name>"` is logged), the others
  still sync and it keeps its last known meetings until the next tick; when every one fails, or
  Google cannot be reached, the sync fails as a whole.
- **Back online.** When a sync could not reach Google at all (offline, or a request or token
  refresh timing out), the next one runs after 15 seconds instead of 90, and so on until one
  reaches Google, so syncing resumes within 15 seconds of the network coming back. Only the first
  of those failures in a row is logged. An HTTP error (such as 503 or 429) waits for the 90-second
  tick.
- **Which events are meetings** (`src/events.ts`): an event with a start and end time (an all-day
  event, with dates, is not), not cancelled, and not declined by me. An event with no one else
  invited counts too, so every timed event on the calendar alerts. An event that stops
  qualifying, or is cancelled or deleted, is removed. A missing title reads "(No title)"; the
  organizer is their name, else their email. All-day events that are not cancelled or declined
  are kept too, for today's agenda only: they never alert.
- **Join link**: the event's Google Meet link (`hangoutLink`), else the first `video` entry point
  of its conference (`conferenceData.entryPoints`). Without either, the meeting alerts without
  Join.
- **Stored.** After each sync, the time of the last full sync, the account's calendars, the
  user's selection (if any) and, for each selected calendar, its sync token, meetings (those that
  ended today included, for the agenda) and all-day events are saved encrypted in the plugin's secret store (key `sync`, in
  `<userData>/secrets/google-calendar.bin`), because they hold the meetings' titles, start and
  end times, organizers and video links. After a restart the last known meetings alert even
  offline, and the next sync is incremental, unless the stored sync was made under other rules
  for which events are meetings (its `meetingRules` differs): then the next sync lists the window
  again, so events the old rules skipped come in. A sync stored before calendars were selected
  (rules 3 and earlier, the primary calendar only) still alerts offline and is listed again in
  full, calendars first. A sync stored before special events were told apart (rules 4) is listed
  again too, so they are recognised. When the operating system offers no encryption,
  they are kept in memory only (each start runs a full sync) and the failure is logged.
  A `sync` key an earlier version left in plain storage is deleted at startup.
- **Signing out**, a refresh Google refuses, or starting signed out clears the meetings (an open
  alert closes), the calendars and the selection, and deletes the stored `sync`; a sync under way is dropped. Signing in again runs
  a full sync.
- A 401 from Calendar (the access token was revoked before it expired) fails like any HTTP error
  until the access token expires, within the hour, and is refreshed.

## Meeting reminders

Settings → Notifications → Meetings (`plugin:google-calendar:reminder-settings` and
`plugin:google-calendar:set-reminder-settings`, stored under the `reminders` key):

- **Meeting notification** (off by default): an OS notification (`ctx.notify`, behind the app's
  "Desktop notifications" switch) 1, 5, 10, 15 or 30 minutes before each meeting (5 by default),
  titled with the meeting and saying "Starts in N minutes". It shows once per meeting and start
  time; a meeting that moves reminds again. Started, handled and snoozed-past-start meetings get
  none; an app started inside the window says how soon the meeting starts. Clicking it opens the
  video link and handles the meeting (as the alert's Join), or opens its calendar page. Which
  meetings already reminded is kept in memory, so restarting the app can remind again.
- **Fullscreen alert**: when the alert opens, at the start or 1, 2, 5 or 10 minutes before (1 by
  default). A change re-plans at once.
- Invalid settings are refused: `Plugin "google-calendar" cannot save the reminder settings: …`.

## Next meeting in the tray

The tray shows **"Next: <title> at <time>"** (disabled) for the meeting that starts next, in the
plugin's single tray group, after the session's item when there is one ("Sign in to Google…" and
the next meeting share the group through the kit's `createTrayParts`). The time uses the system's locale and time zone,
with the weekday when the meeting is not today. It moves on when that meeting starts, and the
group is cleared when there is no next meeting and no session item.

## Handled meetings

A joined, OK'd or snoozed meeting is remembered by its id until it ends (a snooze until it is
over: `{ end, until }`), in the plugin's plain storage
(`storage`, key `handled`: `<userData>/plugin-storage/google-calendar.json`), so it does not alert
again, even after a restart. Handling is final: a handled meeting moved to another start does not
alert again. The record follows the meeting's current end if the meeting moves, and is dropped once
the meeting ends, including after a restart for meetings that ended while the app was closed.
If the records cannot be read the plugin starts with none, and if they cannot be
saved they are kept in memory for this run; both are logged.

## Google sign-in

The session is the kit's OAuth session (`createOAuthSession`, see the kit README); the plugin
supplies Google's endpoints and scopes, the email from the id token, the revoke call and the tray item.

- **Sign in** (`plugin:google-calendar:sign-in`, from Settings → General or the tray) runs the
  host's system-browser sign-in (`ctx.signIn`) with Google's endpoints, the `openid`, `email` and
  `calendar.readonly` scopes, and `access_type=offline` with `prompt=consent` so Google always
  returns a refresh token. Meanwhile the tray item reads "Restart Google sign-in…" and the
  Settings button "Restart sign-in": signing in again cancels the sign-in under way (through the
  `signal` option of `ctx.signIn`) and opens a fresh one, so a closed or lost browser tab never
  leaves the plugin stuck, and every caller gets the outcome of the latest sign-in. A failed sign-in
  leaves the plugin signed out, ready to try again.
- The refresh token and the account email (read from the id token) are stored as `session` in the
  plugin's secret store (`ctx.secrets`), so the plugin stays signed in across restarts. The access
  token is kept in memory only.
- At start, and on resume once the access token has expired, the plugin refreshes the access token
  at Google, without holding up the app's start. Each refresh request times out after 30 seconds.
  If Google answers 400 `invalid_grant` (a revoked or expired refresh token), the session is
  cleared, from the secret store too, and the tray item reads **"Sign in to Google…"**, which
  starts sign-in. Any other 400 or 401 (such as 401 `invalid_client`) is about the OAuth client,
  which signing in again would not fix: the session is kept, the account carries the error, which
  Settings shows, and the tray shows a disabled "Google sign-in is misconfigured" until a refresh
  succeeds. When Google cannot be reached (offline, a timeout, a server error), the session is
  kept.
- A refresh still under way when the user signs out, or signs out and in again, is dropped: its
  token is neither kept nor given to its caller, and the new session refreshes with its own
  refresh token.
- **Sign out** (`plugin:google-calendar:sign-out`) removes the stored tokens and then asks Google
  to revoke the refresh token, without waiting for it. If the tokens cannot be removed, it stays
  signed in and reports the error.
- `plugin:google-calendar:account` answers what Settings shows: `signed-in` with the email (and
  an `error` while Google refuses the OAuth client), `signed-out` (with the `error` of the last
  failed sign-in, also one started from the tray, which is logged too), `signing-in`, or
  `unconfigured`.
- While signed in, the session has no tray item; the tray shows only the next meeting.

The OAuth client comes from the plugin options, which the app sets in its `nuxt.config` under
`googleCalendar`, for example from its own environment variables:

```ts
googleCalendar: {
  clientId: process.env.MY_APP_GOOGLE_CLIENT_ID, // a Google Cloud "Desktop app" client
  clientSecret: process.env.MY_APP_GOOGLE_CLIENT_SECRET
}
```

| Option | Type | Meaning |
| --- | --- | --- |
| `clientId` | `string` | The OAuth client id. Without it, a client entered in Settings is used, if any |
| `clientSecret` | `string` | The client's secret, which Google requires for a Desktop-app client (and documents as not confidential) |

Plugin options are read when the app is built and written into the main bundle only, never into
the page code. `createGoogleCalendarMain` also takes the client as its `google` option. Without a
client id, Settings → General offers a form for one (see below).

### An OAuth client entered in Settings

When the build has no client id, Settings → General asks for a Google Cloud "Desktop app" OAuth
client: its client id and, optionally, its secret.

- `plugin:google-calendar:set-client` takes `{ clientId, clientSecret? }` (both trimmed; an empty
  secret is left out) and answers the account, now `signed-out`. Without a client id it rejects
  with "The Google OAuth client needs a client id, and its secret must be text." and stores
  nothing. `null` removes the client, and the account is `unconfigured` again.
- The client is stored as JSON under `oauth-client` in the plugin's secret store (`ctx.secrets`,
  encrypted with Electron safeStorage) and read at start, so it stays across restarts. An
  unreadable stored value counts as none.
- Changing or removing the client signs out, since a refresh token belongs to the client that
  issued it. If the stored session cannot be removed, the change is refused, the previous client
  is put back and the account stays signed in.
- `plugin:google-calendar:client` answers where the client comes from: `{ source: 'build' }`,
  `{ source: 'settings', clientId }` or `{ source: 'none' }`. The secret never goes back to the
  page.
- A client from the build always wins: Settings shows no form, and `set-client` rejects with
  "This build has its own Google OAuth client, so it cannot be changed in Settings."
- Without either client the account is `unconfigured`: Settings shows the form, the agenda points
  to Settings, and the tray shows a disabled "Google sign-in is not configured".

## Seeing an alert in development

In any build, Settings → General → Test alert opens the alert with a sample meeting.

To see real-looking meetings without a Google account to sign in to, ask for a seed:

```bash
# from the directory of an app that installs the plugin
NUXTBUILDER_DEV_SEED=google-calendar pnpm dev
```

`NUXTBUILDER_DEV_SEED` is the framework's development seed variable: a comma-separated list of
plugin ids (see the [kit README](../../packages/kit/README.md#development-seed)).
Listing `google-calendar` seeds two meetings starting 30 seconds after launch (one with a video
link), so the alert opens right away. A seeded run alerts on the seed only: it does not sync from
Google Calendar. A packaged app never seeds, whatever the environment.

## Tests

`pnpm test` here covers the module (page, settings section, channels) and the main module with a
fake context, the kit's fake clock (wall and monotonic time, timers, sleep, clock changes) and a
fake storage: the alert at T−60 s, grouping, adding to an open alert, sleep and wake, clock changes,
meeting set changes, handled meetings across restarts, Join, OK and Snooze. `src/session.test.ts`
covers the Google session,
with a fake sign-in, a Map-backed secret store and a fake token endpoint. `src/sync.test.ts`
covers sync at the main module, with a fake Google Calendar API (`fakeGoogleCalendar` in
`src/test-fakes.ts`: paging, sync tokens, cancelled entries in incremental syncs, 410, failures)
and the kit's fake clock: each sync rule, the meeting rules, the Join link, changes reaching an open
alert, the tray item, restarts, signing out and today's agenda with its Join. The tests run in a
fixed time zone, `Europe/Madrid` (`vitest.config.ts`), so "today" is a local day, not UTC. `src/runtime` is
type-checked by the app that installs the plugin (`pnpm typecheck` in that app).
