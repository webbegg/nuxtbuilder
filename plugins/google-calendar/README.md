# @nuxtbuilder/plugin-google-calendar

Meeting alerts for Indaface: one minute before a meeting starts, an always-on-top alert lists
every due meeting, with Join and Dismiss. It signs in to Google through the system browser; sync
comes later, so for now the meetings come from a local, in-memory meeting set.

| Part | Where |
| --- | --- |
| Main module: the meeting set, which meetings are due, the alert, Join and Dismiss | `src/main.ts` |
| A meeting and the "due" rule | `src/meetings.ts` |
| Route, channels and the data the alert page gets | `src/alert.ts` |
| Google session: sign-in, stored tokens, refresh, sign-out, the tray item | `src/session.ts` |
| The account Settings shows, and its channels | `src/account.ts` |
| Settings → General section: the account with Sign in or Sign out | `src/runtime/settings/GeneralSection.vue` |
| Alert page `/google-calendar/alert`, without the app shell | `src/runtime/pages/alert.vue` |
| Wiring (page, settings section, main entry, channels) | `src/module.ts` |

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
fake context: open, Join and Dismiss, and the Google session (`src/session.test.ts`, with a fake
sign-in, a Map-backed secret store and a fake token endpoint). `src/runtime` is type-checked by Indaface (`pnpm typecheck` in `apps/indaface`).
