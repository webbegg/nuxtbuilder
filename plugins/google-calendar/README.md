# @nuxtbuilder/plugin-google-calendar

Meeting alerts for Indaface: one minute before a meeting starts, an always-on-top alert lists
every due meeting, with Join and Dismiss. Google Calendar sign-in and sync come later; for now the
meetings come from a local, in-memory meeting set.

| Part | Where |
| --- | --- |
| Main module: planning the alert, Join and Dismiss | `src/main.ts` |
| A meeting, the meeting set, the "due" rule and the next alert time | `src/meetings.ts` |
| Handled (joined or dismissed) meetings, persisted until they end | `src/handled.ts` |
| Noticing wall-clock and time zone changes | `src/clock.ts` |
| Route, channels and the data the alert page gets | `src/alert.ts` |
| Alert page `/google-calendar/alert`, without the app shell | `src/runtime/pages/alert.vue` |
| Wiring (page, main entry, channels) | `src/module.ts` |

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

## Seeing an alert in development

The meeting set is empty unless you ask for a seed:

```bash
GOOGLE_CALENDAR_DEV_SEED=1 pnpm --filter indaface dev
```

This seeds two meetings starting 30 seconds after launch (one with a video link), so the alert
opens right away. The seed is read only when `import.meta.env.DEV` is true; Vite replaces it with
`false` in a build, so a packaged app never seeds, whatever the environment.

## Tests

`pnpm test` here covers the module (page, channels) and the main module with a fake context, a fake
clock (wall and monotonic time, timers, sleep, clock changes) and a fake storage: the alert at
T−60 s, grouping, adding to an open alert, sleep and wake, clock changes, meeting set changes,
handled meetings across restarts, Join and Dismiss. `src/clock.test.ts` covers the clock watcher
with hand-driven clocks. `src/runtime` is type-checked by Indaface (`pnpm typecheck` in `apps/indaface`).
