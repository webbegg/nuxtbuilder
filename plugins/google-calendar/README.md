# @nuxtbuilder/plugin-google-calendar

Meeting alerts for Indaface: one minute before a meeting starts, an always-on-top alert lists
every due meeting, with Join and Dismiss. It signs in to Google through the system browser; sync
comes later, so for now the meetings come from a local, in-memory meeting set.

| Part | Where |
| --- | --- |
| Main module: planning the alert, Join and Dismiss | `src/main.ts` |
| A meeting, the meeting set, the "due" rule and the next alert time | `src/meetings.ts` |
| Handled (joined or dismissed) meetings, persisted until they end | `src/handled.ts` |
| Noticing wall-clock and time zone changes | `src/clock.ts` |
| Route, channels and the data the alert page gets | `src/alert.ts` |
| Google session: sign-in, stored tokens, refresh, sign-out, the tray item | `src/session.ts` |
| The account Settings shows, and its channels | `src/account.ts` |
| Settings → General section: the account with Sign in or Sign out | `src/runtime/settings/GeneralSection.vue` |
| Alert page `/google-calendar/alert`, without the app shell | `src/runtime/pages/alert.vue` |
| Wiring (page, settings section, main entry, channels) | `src/module.ts` |

## Behavior

- A meeting is due from one minute before its start until its end, unless it was joined or
  dismissed. Every due meeting is listed in the plugin's single alert window, which shows each
  title, start time and organizer: the alert opens (`alerts.open`) when the first meeting becomes
  due, a meeting that becomes due while it is open is added to it (`alerts.update`), a meeting
  that ends leaves it, and an empty alert closes.
- **Join** (`plugin:google-calendar:join`, with a meeting id) opens that meeting's video link in
  the browser and marks it handled. The alert keeps the other meetings, or closes when none is
  left. Only a listed meeting with a video link can be joined; the link never reaches the page. If
  the browser cannot be opened, nothing changes.
- **Dismiss** (`plugin:google-calendar:dismiss`) marks every listed meeting handled and closes the
  alert.
- `plugin:google-calendar:alert` answers the page with what the alert lists.

## Timing

Alert times come from the meetings' absolute start times (UTC) minus 60 seconds, never from a
countdown. The plugin re-plans at start, after every change to the meeting set, on wake from sleep
(`onResume`) and when the wall clock or the time zone changes. Each plan reads the wall clock,
shows what is due, and sets one timer for the next moment the alert changes (an alert time or the
end of a listed or handled meeting); the next plan replaces it, so no timer is trusted across sleep
or a clock change. After waking, every meeting whose alert time passed during sleep and that has
not ended is listed; meetings that ended during sleep are not.

Electron has no event for a clock or time zone change, so `watchClockChanges` (`src/clock.ts`)
compares the wall clock with the monotonic clock every 10 seconds; a drift above 2 seconds, or a
different time zone name or offset, re-plans. A time zone change never moves an alert time, which is
absolute, but it is re-planned all the same.

The meeting set is a `MeetingSet` (`createMeetingSet` in `src/meetings.ts`): Google Calendar sync
will call `replace` with the meetings it fetched, and the main module re-plans on each change. A
meeting added, moved or removed is planned again: a moved meeting leaves the alert if it is no
longer due and alerts at its new time.

## Handled meetings

A joined or dismissed meeting is remembered until it ends, in the plugin's plain storage
(`storage`, key `handled`: `<userData>/plugin-storage/google-calendar.json`), so it does not alert
again, even after a restart. The record follows the meeting's end if the end moves, and is dropped
once the meeting ends, including after a restart for meetings that ended while the app was closed.
It covers the meeting at the start it was handled for: a handled meeting moved to another start
alerts again. If the records cannot be read the plugin starts with none, and if they cannot be
saved they are kept in memory for this run; both are logged.

## Google sign-in

- **Sign in** (`plugin:google-calendar:sign-in`, from Settings → General or the tray) runs the
  host's system-browser sign-in (`ctx.signIn`) with Google's endpoints, the `openid`, `email` and
  `calendar.readonly` scopes, and `access_type=offline` with `prompt=consent` so Google always
  returns a refresh token. Meanwhile the tray item reads "Signing in to Google…" (disabled); a
  second request shares the sign-in under way. A cancelled, failed or abandoned sign-in leaves the
  plugin signed out, ready to try again.
- The refresh token and the account email (read from the id token) are stored as `session` in the
  plugin's secret store (`ctx.secrets`), so the plugin stays signed in across restarts. The access
  token is kept in memory only.
- At start, and on resume once the access token has expired, the plugin refreshes the access token
  at Google, without holding up the app's start. If Google refuses (HTTP 400 or 401, which is how
  it answers a revoked or expired refresh token), the session is cleared, from the secret store
  too, and the tray item reads **"Sign in to Google…"**, which starts sign-in. When Google cannot
  be reached (offline, a server error), the session is kept.
- **Sign out** (`plugin:google-calendar:sign-out`) removes the stored tokens and then asks Google
  to revoke the refresh token, without waiting for it. If the tokens cannot be removed, it stays
  signed in and reports the error.
- `plugin:google-calendar:account` answers what Settings shows: `signed-in` with the email,
  `signed-out`, `signing-in`, or `unconfigured`.
- While signed in, the plugin has no tray item.

The OAuth client comes from the app's build: `MAIN_VITE_GOOGLE_CLIENT_ID` and
`MAIN_VITE_GOOGLE_CLIENT_SECRET`, which electron-vite replaces at build time (see
[Indaface's README](../../apps/indaface/README.md#google-sign-in)). `createGoogleCalendarMain`
also takes the client as its `google` option. Without a client id the account is `unconfigured`:
Settings says so and the tray shows a disabled "Google sign-in is not configured".

## Seeing an alert in development

The meeting set is empty unless you ask for a seed:

```bash
GOOGLE_CALENDAR_DEV_SEED=1 pnpm --filter indaface dev
```

This seeds two meetings starting 30 seconds after launch (one with a video link), so the alert
opens right away. The seed is read only when `import.meta.env.DEV` is true; Vite replaces it with
`false` in a build, so a packaged app never seeds, whatever the environment.

## Tests

`pnpm test` here covers the module (page, settings section, channels) and the main module with a
fake context, a fake clock (wall and monotonic time, timers, sleep, clock changes) and a fake
storage: the alert at T−60 s, grouping, adding to an open alert, sleep and wake, clock changes,
meeting set changes, handled meetings across restarts, Join and Dismiss. `src/clock.test.ts`
covers the clock watcher with hand-driven clocks, and `src/session.test.ts` the Google session,
with a fake sign-in, a Map-backed secret store and a fake token endpoint. `src/runtime` is
type-checked by Indaface (`pnpm typecheck` in `apps/indaface`).
