# @nuxtbuilder/plugin-google-calendar

Meeting alerts for Indaface: one minute before a meeting starts, an always-on-top alert lists
every due meeting, with Join and Dismiss. Google Calendar sign-in and sync come later; for now the
meetings come from a local, in-memory meeting set.

| Part | Where |
| --- | --- |
| Main module: the meeting set, which meetings are due, the alert, Join and Dismiss | `src/main.ts` |
| A meeting and the "due" rule | `src/meetings.ts` |
| Route, channels and the data the alert page gets | `src/alert.ts` |
| Alert page `/google-calendar/alert`, without the app shell | `src/runtime/pages/alert.vue` |
| Wiring (page, main entry, channels) | `src/module.ts` |

## Behavior

- A meeting is due from one minute before its start until its end, unless it was joined or
  dismissed. At start and on resume, every due meeting is listed in the plugin's single alert
  window (`alerts.open`), which shows each title, start time and organizer.
- **Join** (`plugin:google-calendar:join`, with a meeting id) opens that meeting's video link in
  the browser and marks it handled. The alert keeps the other meetings, or closes when none is
  left. Only a listed meeting with a video link can be joined; the link never reaches the page. If
  the browser cannot be opened, nothing changes.
- **Dismiss** (`plugin:google-calendar:dismiss`) marks every listed meeting handled and closes the
  alert.
- `plugin:google-calendar:alert` answers the page with what the alert lists.

Handled meetings are kept in memory for now, so a restart alerts again.

## Seeing an alert in development

The meeting set is empty unless you ask for a seed:

```bash
GOOGLE_CALENDAR_DEV_SEED=1 pnpm --filter indaface dev
```

This seeds two meetings starting 30 seconds after launch (one with a video link), so the alert
opens right away. The seed is read only when `import.meta.env.DEV` is true; Vite replaces it with
`false` in a build, so a packaged app never seeds, whatever the environment.

## Tests

`pnpm test` here covers the module (page, channels) and the main module with a fake context: open,
Join and Dismiss. `src/runtime` is type-checked by Indaface (`pnpm typecheck` in `apps/indaface`).
