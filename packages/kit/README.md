# @nuxtbuilder/kit

Authoring API for NuxtBuilder desktop plugins. A plugin is a Nuxt module; this
package wraps `defineNuxtModule` with id validation, namespaces and a typed
Electron main-process contribution. Consumed from source (`workspace:*`), no build step.
The terms used here are defined in the [kit glossary](GLOSSARY.md).

## `defineDesktopPlugin` (`@nuxtbuilder/kit`)

```ts
import { defineDesktopPlugin } from '@nuxtbuilder/kit'

export default defineDesktopPlugin({
  meta: { id: 'my-notes', url: import.meta.url }, // name?, version?, configKey?
  defaults: { greeting: 'hi' },
  moduleDependencies: {},
  main: { entry: './main.ts', channels: ['plugin:my-notes:save'] },
  setup(options, nuxt, ctx) {
    ctx.addComponentsDir('./runtime/components') // prefix: MyNotes
    ctx.addServerRoute('/api/_my-notes/list', './runtime/server/list')
    ctx.addPage('notes', './runtime/pages/notes.vue') // /my-notes/notes
    ctx.addAlertPage('alert', './runtime/pages/alert.vue') // /my-notes/alert, no app shell
    ctx.addNavItem({ label: 'Notes', icon: 'i-lucide-notebook', to: 'notes' }) // sidebar + ⌘K
  }
})
```

- `id` must match `/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/`; errors are thrown at definition time.
- Module name defaults to `@nuxtbuilder/plugin-<id>`, `configKey` to the camelCase id.
- `ctx`: `id`, `channel(name)` (`plugin:<id>:<name>`), `apiPrefix` (`/api/_<id>/`),
  `pagePrefix` (`/<id>/`), `componentPrefix` (PascalCase id), `resolve(...paths)` (needs `meta.url`),
  `addServerRoute`, `addComponentsDir`, `addPage` and `addAlertPage` (enforce the namespaces; plain
  `nuxt/kit` calls still work), `addGeneralSettingsSection(component)` (a section in Settings → General),
  `addSettingsSection(section, component)` (a section in Settings → General, Integrations or Notifications),
  `addSettingsPage({ label, icon? }, component)` (the plugin's own Settings section).
- `ctx.addPage(path, file)` adds a page under `pagePrefix` and returns its full path. `path` is
  relative to the prefix (`'notes'` is `/<id>/notes`, `''` is `/<id>`); an absolute path must already
  live under it. A path outside the prefix, or with `.` or `..` segments, throws, which fails the
  build. The page is named after its path (`<id>-notes`); `file` is absolute or relative to `meta.url`.
- `ctx.addAlertPage(path, file)` is `addPage` for the page an alert window shows (`alerts.open`): the
  same prefix and checks, and the page renders without the app shell (`meta: { shell: false }`).
- `ctx.addAssistantPanel({ label, icon? }, component)` adds the app's assistant panel. The shell
  shows `component` on the right of every page, with a navbar toggle and ⌘J. It is resizable, and
  its width and open state persist; below `lg` it becomes a slideover. The panel reads what the
  user sees with core's `useViewContext().snapshot()` or `.text()`. Allowed once per plugin and
  once per app: a second panel fails the build, naming both plugins. An empty label, an icon that
  is not a string, or no component throws. It pushes `{ id, label, icon?, component }` through the
  `desktop:assistant-panels` hook into `#build/desktop/assistant-panel` (ADR 0007).
- `ctx.addNavItem({ label, icon?, to? })` adds a nav item: an entry in the app's sidebar (shown
  when the app turns the sidebar shell on, `appConfig.shell.sidebar`) and a "Go to" command in the
  ⌘K command palette (always). `to` is a page of the plugin, resolved like `addPage` (`''` or absent
  is `/<id>`); a path outside the prefix, an empty label or an icon that is not a string throws.
  The label is trimmed. Two items linking to the same page, from any plugins, fail the build. An
  item is active on its page and the pages below it, unless another item links below it. The icon
  name must appear literally in the plugin's files: the client icon bundle is built from a scan. It pushes `{ id, label, icon?, to }`
  through the `desktop:nav-items` hook; core collects the items into `#build/desktop/nav-items`, after
  the built-in Home item, in plugin order.
- `main.channels` must be `plugin:<id>:<name>` (name `/^[a-z][a-zA-Z0-9-]*$/`), no duplicates.
  `main.entry` is absolute or relative to `meta.url`. The plugin pushes
  `{ id, entry, channels }` (plus `options` when there are any) through the
  `desktop:main-contributions` hook, which the core framework module calls to collect
  contributions.
- **Plugin options** (with `main`): the resolved options (`defaults` merged under the app's
  `nuxt.config[configKey]`) go with the contribution and reach the main module as `ctx.options`.
  They must be JSON-serializable (strings, numbers, booleans, `null`, arrays, plain objects;
  `undefined` properties are dropped): anything else, such as a function or a `Date`, fails the
  build with a message naming the plugin and the option. They are written into the main bundle
  only, never into the renderer, so an app can pass a secret such as an OAuth client secret:

  ```ts
  // the app's nuxt.config.ts
  myNotes: { apiKey: process.env.MY_NOTES_API_KEY }
  ```
- With `meta.url`, the plugin's directory is also pushed through the `desktop:tailwind-sources`
  hook, so core scans it for Tailwind utility classes (`@source`). Without `meta.url`, nothing is scanned.
- `ctx.addGeneralSettingsSection(component)` pushes `{ id, component }` (the component path, absolute
  or relative to `meta.url`; an empty path throws) through the `desktop:general-settings-sections`
  hook. `ctx.addSettingsSection(section, component)` pushes `{ id, component, section }` through the
  same hook; `section` is `general`, `integrations` or `notifications` (`PLUGIN_SETTINGS_SECTIONS`),
  anything else throws. Core collects the sections into `#build/desktop/settings-sections` and
  each Settings section renders its own below its built-in settings, in plugin order.
- `ctx.addSettingsPage({ label, icon? }, component)` gives the plugin its own section of Settings:
  an entry after the built-in sections (in plugin order, below a separator), and in the ⌘K
  palette. Its id is the plugin id, so `<scheme>://settings/<id>` opens it and
  `useSettings().open('<id>')` too. Once per plugin; an empty label, an icon that is not a string
  or no component throws. It pushes `{ id, label, icon?, component }` through the
  `desktop:settings-pages` hook; core collects the pages into `#build/desktop/settings-pages`,
  and fails the build when a plugin id is a built-in section's (`general`, `appearance`,
  `integrations`, `notifications`). The page renders in an error boundary. Prefer it to a block in
  General for a plugin with its own settings (ADR 0005).

## `defineDesktopMain` (`@nuxtbuilder/kit/main`)

Nuxt-free, safe to bundle into the Electron main process.

```ts
import { defineDesktopMain } from '@nuxtbuilder/kit/main'

export default defineDesktopMain(({ handle }) => {
  handle('plugin:my-notes:save', (event, note) => { /* ... */ })
})
```

The host passes a `DesktopMainContext` (all structural types, no `electron` import):

| Member | Behavior |
| --- | --- |
| `handle(channel, handler)` | Only accepts declared channels; runs behind the trusted-sender check |
| `push(channel, data)` | The push channel: sends `data` on a declared channel to every window that shows one of the plugin's own pages (`/<id>` and below) on the app's origin; other windows and other plugins' pages never get it. The plugin that adds the assistant panel (`ctx.addAssistantPanel`) is the exception: the main window gets its pushes on any page, since the panel is beside every page (ADR 0008). Throws for an undeclared channel. `data` must survive structured cloning. A push reaches only the pages open at that moment (nothing is kept for a later subscriber). The page listens with `window.desktop.onPush(channel, listener)`, which returns the unsubscribe function |
| `onStart(hook)` | Runs once the host is ready (every plugin registered), with or without a window. A failure fails the startup |
| `onStop(hook)` | Runs when the app quits, within the host's shutdown timeout. A failure is logged |
| `onResume(hook)` | Runs when the system wakes from sleep. A failure is logged |
| `onClockChange(hook)` | Runs when the wall clock jumps (set by the user or by network time) or the time zone changes, not as time passes normally. The host checks every 10 s, so a wake from sleep may run it once too. Re-plan wall-clock work there, as on `onResume`. A failure is logged |
| `tray.set(items)` / `tray.clear()` | Sets (or updates) and clears the plugin's own group of tray items, `DesktopTrayItem` `{ label, enabled?, click }` (a `click` that throws is caught and logged). The group is keyed by the plugin id. Shown in background mode only |
| `tray.setTitle(text)` | The plugin's text beside the tray icon in the macOS menu bar, such as a countdown (other systems show none); `''` takes it off. Every plugin's title shows, in manifest order, joined with ` · `. `checkTrayTitle` is the check behind it: anything but one line of at most `TRAY_TITLE_MAX_LENGTH` (40) characters, with no control characters or bidi overrides, throws. `setTitle` is a new required member of `DesktopTray`: code that builds its own `DesktopTray` must add it. Shown in background mode only. The fake keeps the last title in `trayTitle` |
| `signIn(provider, options?)` | System-browser OAuth sign-in with PKCE, `state` and a one-shot `127.0.0.1` redirect. Takes a `DesktopSignInProvider` and optionally `{ signal }` to cancel it, resolves with `DesktopSignInTokens`, rejects with an error whose `code` is a `DesktopSignInErrorCode` |
| `secrets` | `DesktopSecrets`: `get`, `set` and `delete` of string values in the plugin's own namespace, encrypted with the OS keychain. `set` rejects when encryption is unavailable |
| `storage` | `DesktopStorage`: `get`, `set` and `delete` of plain (unencrypted) JSON values in the plugin's own namespace, for state that is not secret. `get` resolves with a fresh copy |
| `alerts.open(route, data, options?)` / `alerts.update(data)` / `alerts.close()` | `DesktopAlerts`: the plugin's single alert window (frameless, above full-screen apps, on every workspace, on the display under the cursor, shown without focus). `open` reuses an open alert and throws for a route that is not an app path or is outside the plugin's pages (`/<id>` and below). `options` (`DesktopAlertOptions`) apply when the alert opens (an open alert keeps its mode and size): `{ width, height }` sets the window size in pixels (`DesktopAlertSize`; each dimension left out is the default 420 × 360, the host keeps it within 280–960 wide and 160–800 high, and a dimension that is not a finite number throws); `{ fullscreen: true }` covers the whole display under the cursor, the macOS menu bar included, with a transparent window over a native blur of the desktop (macOS vibrancy, Windows acrylic, none on Linux), so the page paints its own translucent background; a `fullscreen` that is not a boolean, or a width or height given with it, throws. The page receives the data of `open` and every `update` through `window.desktop.onAlertData`, even when it subscribes after the data was sent, and may also read it through a plugin channel (core: `useAlertData` does both) |
| `badge.set(count)` / `badge.clear()` | `DesktopBadge`: the plugin's own count on the app icon (the macOS Dock badge, or a Linux launcher's count; Windows shows none), such as approvals waiting on the user. The icon shows the total of every plugin's count, and nothing at 0. `checkBadgeCount` is the check behind it: anything but a non-negative integer throws. A background app's Dock icon, and so its badge, shows only while its main window is open. The fake keeps the last count in `badgeCount` |
| `notify({ title, body?, onClick? })` | `DesktopNotification`: shows an OS notification and returns `true`, or `false` without showing it while the user has turned off Desktop notifications (Settings → Notifications) or the system cannot show them. `onClick` runs in the main process on a click; a failure is logged. `checkDesktopNotification` is the check behind it: an empty `title`, a `body` that is not a string and an `onClick` that is not a function throw. The fake records shown notifications in `notifications` and shows none while `notificationsEnabled` is `false` |
| `openExternal(url)` | Opens an `http(s)` URL in the system browser; rejects for any other URL |
| `dataDirectory` | The absolute path of the plugin's own data directory, `<userData>/plugin-data/<plugin id>`, for files it keeps (caches, worktrees...). The host creates it, readable by the user only, before `register` runs and keeps its contents across runs; no other plugin gets the same one |
| `pickFolder(options?)` | Asks the user for a folder with the system's folder dialog (which also lets them create one). Takes `DesktopFolderPickerOptions` `{ title?, defaultPath? }`, resolves with the chosen folder's absolute path, or with `undefined` when the user cancels |
| `devSeed` | `true` when the plugin should load its development sample data: its id is listed in `NUXTBUILDER_DEV_SEED`. Always `false` in a packaged app (see [Development seed](#development-seed)) |
| `options` | The plugin options from the app's build, as a JSON object (`{}` when there are none), typed `DesktopPluginOptionValues` (`Readonly<Record<string, unknown>>`, exported by `@nuxtbuilder/kit` and `@nuxtbuilder/kit/main`). Check each value's type before using it |
| `addAction(action)` | Adds a `DesktopAction` the assistant may run (ADR 0009), typed with `defineAction({ name, title?, description, input, readOnly?, run })`. `input` is an object schema with `shape` and `safeParse`, such as Zod's `z.object(...)` (the kit does not depend on Zod), and `run` gets the parsed input and `{ signal }` (`DesktopActionRun`), which aborts when the caller stops waiting. The id is `<plugin id>__<name>`, at most 54 characters (`actionId`, `MAX_ACTION_ID_LENGTH`). `readOnly: true` means it changes nothing. Leave it out and the user approves each run. `checkDesktopAction` is the check behind it, and a name added twice throws |
| `assistant` | `DesktopAssistant`, for the plugin that fills the assistant panel only (`undefined` for every other plugin): `actions()` lists every plugin's `DesktopActionInfo`, `runAction(id, input, { signal }?)` checks the input against the schema and runs the action with the signal (an aborted one runs nothing), `commands()` lists the main window's ⌘K commands and `runCommand(id, { signal }?)` asks the page to run one and waits for it (ADR 0010), `pages` and `settingsSections` describe the app, and `open(link)` shows a page or Settings in the main window as a deep link would. The host asks the user nothing, so that plugin must ask before each action that is not `readOnly` |

`handle`, `addAction` and the `on*` hooks may only be called while `register` runs; `push`, `tray`, `alerts`,
`badge`, `notify`, `openExternal`, `signIn`, `secrets`, `storage`, `dataDirectory`, `pickFolder` and `options` work
at any time.
Hooks may be async (`DesktopLifecycleHook`). See [Writing a plugin](../../docs/writing-a-plugin.md#the-main-module-context).

An app can run a main module of its own without a plugin (ADR 0013). Set `desktop.main` in its
`nuxt.config`:

```ts
desktop: { main: { entry: './desktop/main.ts', channels: ['plugin:app:sync'] } }
```

The module runs as `app`, with the same context: actions `app__<name>`, channels
`plugin:app:<name>` (none when left out), and its own storage. The build fails when the entry is
not a file or a plugin has the id `app`. Its `push` reaches every page that is not a plugin's
(`/<plugin id>` and below), where `onPush` may listen on its channels; `alerts` stay under `/app`.

Every member is required, `devSeed` and `onClockChange` included, so a context built by hand (in
a test, say) stops compiling when the host adds a member. Start one from
`fakeDesktopMainContext()` (from `@nuxtbuilder/kit/testing`, see
[below](#fakedesktopmaincontext-nuxtbuilderkittesting)) and override only what the test needs.

### Development seed

One framework environment variable, `NUXTBUILDER_DEV_SEED`, lists the plugin ids that get their
development sample data, comma-separated:

```bash
NUXTBUILDER_DEV_SEED=google-calendar,my-notes pnpm dev
```

A listed plugin sees `ctx.devSeed === true` and loads its own sample data instead of (or on top
of) its real data; the data itself stays in the plugin. The host reads the variable once at
startup and ignores it in a packaged app, so `devSeed` is always `false` there and sample data
never reaches users. Plugins do not define seed variables of their own.

### `createTrayParts(tray)` (`@nuxtbuilder/kit/main`)

Splits the plugin's one tray group into parts, so several parts of a plugin can each keep
their own items without overwriting each other. Each `part()` is a `DesktopTray` whose `set`
and `clear` change only that part's items. The group shows every part's items in the order
the parts were created (an update does not reshuffle the menu), and is cleared when no part
has items.

```ts
export default defineDesktopMain(({ tray }) => {
  const parts = createTrayParts(tray)
  const session = parts.part() // always shown first
  const status = parts.part()
  status.set([{ label: 'Up to date', enabled: false, click: () => {} }])
  session.set([{ label: 'Sign in…', click: () => { /* ... */ } }])
  session.clear() // the status item stays
})
```

### `DesktopTimers` and `nodeTimers` (`@nuxtbuilder/kit/main`)

The timer seam: a plugin schedules its work through a `DesktopTimers`
(`setTimeout(fn, ms)` returns a timer, `clearTimeout(timer)` cancels it) and takes it as an
option, so its tests can pass the fake clock's timers instead. `nodeTimers` is the
implementation on Node's timers. A delay above `MAX_TIMER_DELAY_MS` (2^31 - 1 ms, about
24.8 days), which a plain `setTimeout` fires after 1 ms, is armed in steps until the whole
delay has passed.

Timers count the time the process is awake: they do not run during sleep and do not follow
a change of the wall clock. Work tied to a wall-clock time re-plans from the wall clock on
`onResume` and `onClockChange`:

```ts
export function createReminders({ timers = nodeTimers, now = Date.now } = {}) {
  return defineDesktopMain(({ onStart, onStop, onResume, onClockChange }) => {
    let timer: unknown
    const plan = (): void => {
      timers.clearTimeout(timer)
      timer = timers.setTimeout(plan, nextReminderAt(now()) - now())
    }
    onStart(plan)
    onResume(plan)
    onClockChange(plan)
    onStop(() => timers.clearTimeout(timer))
  })
}
```

### `createOAuthSession(ctx, options)` (`@nuxtbuilder/kit/main`)

Keeps a plugin signed in to an OAuth 2.0 provider, on top of `signIn` (which does PKCE, the
loopback redirect and the code exchange). Call it while `register` runs: it adds an `onStart`
hook that reads the stored session (and checks it with a refresh, without holding up the start)
and an `onResume` hook that refreshes an expired access token. It returns an `OAuthSession`:

| Member | Behavior |
| --- | --- |
| `account()` | The `OAuthAccount`: `unconfigured` (no client given, loaded or set), `signed-out` (with the `error` of a failed sign-in), `signing-in`, or `signed-in` with the identity (and an `error` while the provider refuses the client) |
| `signIn()` | Signs in and stores `{ ...identity, refreshToken }` as JSON under `secretKey` (default `session`) in `secrets`. Starting again while a sign-in is pending cancels it (through `signIn`'s `signal`) and starts a fresh one; every caller gets the latest outcome, and only the latest decides what is stored. Tokens without a refresh token, or that `identity` throws for, are refused |
| `accessToken({ refresh? })` | A current access token, refreshed at the token endpoint when it expires within `expiryMarginMs` (default 60 s), or always with `refresh`. Concurrent callers share one refresh. Each refresh request times out after `refreshTimeoutMs` (default 30 s). A rejected grant (400 `invalid_grant`) counts as revoked access: it signs out and clears the stored session. Another 400 or 401 keeps the session and sets the account's `error` (`clientRefused`). No answer (offline, the timeout) or a server error (5xx) rejects with `OAuthTransientError` and keeps the session. `undefined` while not signed in, for any other error answer, or an answer without an access token |
| `signOut()` | Removes the stored session, then calls the provider's `revoke` with the refresh token and a `signal` that aborts after `refreshTimeoutMs`, without waiting (a failure is ignored). Rejects, still signed in, when the session cannot be removed |
| `setClient(client)` | Changes the client, or removes it (`undefined`, back to `unconfigured`). A refresh token belongs to the client that issued it, so the stored session is removed first, as `signOut` does (and rejects, keeping both, when it cannot be removed). A pending sign-in is cancelled, and a refresh that answers after the change gives no token |

The provider is data (`OAuthProvider`): `name` (for messages), `authorizationEndpoint`,
`tokenEndpoint`, `scopes`, `authorizationParams?`, `identity(tokens)` (reads the account
identity, such as an email, from the sign-in's tokens; an `OAuthIdentity`, which cannot use the keys `refreshToken`, `status` or `error`), `storedIdentity(stored)` (reads it back
from the stored session; `undefined` starts signed out), and optionally `revoke(refreshToken, { signal })` and
`clientRefused(code)`. `options` also take `client` (`OAuthClient`), `loadClient()` (read at
start when no `client` is given, such as a client the user entered and the plugin stored;
`undefined` or a rejection stays `unconfigured`), `onChange(account)` (after every change), and `fetch` and `now` for tests. `OAuthAccount<Identity>` is also exported by
`@nuxtbuilder/kit/shared`, for the Settings section. The Google Calendar plugin
(`plugins/google-calendar/src/session.ts`) supplies only Google's part:

```ts
export default defineDesktopMain(({ handle, onStart, onResume, signIn, secrets }) => {
  const session = createOAuthSession({ onStart, onResume, signIn, secrets }, {
    provider: {
      name: 'Google',
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
      scopes: ['openid', 'email', 'https://www.googleapis.com/auth/calendar.readonly'],
      authorizationParams: { access_type: 'offline', prompt: 'consent' },
      identity: ({ idToken }) => ({ email: emailOf(idToken) }), // throws without one
      storedIdentity: ({ email }) => (typeof email === 'string' ? { email } : undefined),
      revoke: (token, { signal }) => fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }), signal })
    },
    client: { clientId, clientSecret },
    onChange: (account) => { /* update the tray item */ }
  })
  handle('plugin:google-calendar:account', () => session.account())
  handle('plugin:google-calendar:sign-in', () => session.signIn())
  handle('plugin:google-calendar:sign-out', () => session.signOut())
})
```

### Paths of dropped files (`window.desktop.pathForFile`)

A page that needs the path of a file the user dropped onto it (or picked with a file input)
calls `window.desktop.pathForFile(file)`: the preload resolves it with Electron's
`webUtils.getPathForFile`, without IPC, and answers `''` for a `File` the page built itself.
Pages never import `electron`. Hand the path to the plugin's main module on a declared channel,
and check it there: it comes from the renderer.

## `errorMessage` (`@nuxtbuilder/kit/shared`, `@nuxtbuilder/kit/main`)

Turns a thrown value into a message: the `message` of an `Error`, and `String(value)` for
anything else (a thrown string as it is). `@nuxtbuilder/kit/shared` imports nothing, so pages
and components can use it in the renderer; `@nuxtbuilder/kit/main` re-exports it for
main-process code.

```ts
import { errorMessage } from '@nuxtbuilder/kit/shared'

try {
  await signIn()
} catch (error) {
  message.value = errorMessage(error)
}
```

## `fakeDesktopMainContext` (`@nuxtbuilder/kit/testing`)

A `DesktopMainContext` for a plugin's main-module tests, with no test runner or Electron
dependency. It works in memory and records the registered `handlers` and `hooks`, the
`pushed` events in order (`{ channel, data }`, `data` a structured clone, so data that cannot be
cloned throws as on the host), the last `trayItems` and `badgeCount`, the open `alert` (with its `size` and `fullscreen` when they were given), `openedUrls`, `secretValues` and `storedValues`; `signIn` rejects
unless given, `pickFolder` answers from the `folderPicks` queue a test fills (`undefined`, a
cancel, once it is empty), `dataDirectory` is a path that does not exist unless given
(`fakeDesktopMainContext({ dataDirectory: tmp })`, such as a folder from `mkdtemp`, to let the
plugin write files), `devSeed` is `false` unless given (`fakeDesktopMainContext({ devSeed: true })`), and
`options` is `{}` unless given (`fakeDesktopMainContext({ options: { ... } })`). `addAction` checks each
action and records it in `actions` by name, `runAction(name, input)` runs one with its input checked as
the host does, and `assistant` is `undefined` unless given.
`fakeDesktopMainContext(overrides)` replaces any member, such as a mock. See
[Writing a plugin](../../docs/writing-a-plugin.md#testing).

`fakeDesktopMainContext(overrides, options)` also takes `FakeDesktopMainContextOptions`:

| Option | What it does |
| --- | --- |
| `secretValues` | The `Map<string, string>` that `secrets` reads and writes (and `ctx.secretValues` is). Give two contexts the same map to share the data, as two instances of a plugin would across a restart |
| `storedValues` | The same for `storage`, a `Map<string, unknown>`. `storage` still stores and returns JSON copies |
| `spy` | A `FakeSpy`, such as `vi.fn` or `jest.fn`, that wraps each `secrets` and `storage` method. The methods keep working on the maps, and a test can count, inspect and replace their calls through the spy. The kit imports no test runner: the test passes its own |
| `clock` | A `FakeClock` (see below) whose `clockChanged()` runs this context's `onClockChange` hooks |
| `pluginId` | The plugin id `addAction` checks action ids with; `plugin` when left out |

```ts
const storedValues = new Map<string, unknown>([['handled', ['standup']]])
const ctx = fakeDesktopMainContext({}, { storedValues, spy: vi.fn })
vi.mocked(ctx.storage.set).mockRejectedValueOnce(new Error('read-only disk'))
await register(ctx)
expect(ctx.storage.set).toHaveBeenCalledOnce()
```

### `fakeClock` (`@nuxtbuilder/kit/testing`)

`fakeClock(start)` returns a `FakeClock` for the timer seam, with no test runner dependency.
Its `now()` is the wall clock, starting at `start`; its `timers` (a `DesktopTimers`) run on a
separate monotonic clock (`monotonicNow()`), like Node's:

| Member | What it does |
| --- | --- |
| `advance(ms)` / `advanceTo(at)` | Lets awake time pass (until the wall clock reads `at`): both clocks move and due timers fire in order, each with the clocks at its own time, letting their promises settle |
| `sleep(ms)` | Moves only the wall clock: timers do not run during sleep |
| `setWall(at)` | Sets the wall clock, as a user or network time would, without reporting it |
| `clockChanged()` | Reports a clock or time zone change: runs, and awaits, the `onClockChange` hooks of every fake context given this clock |
| `pendingTimers()` | How many timers are set and not yet fired or cleared |

```ts
const clock = fakeClock(Date.UTC(2026, 0, 1, 9))
const ctx = fakeDesktopMainContext({}, { clock })
await createReminders({ timers: clock.timers, now: clock.now })(ctx)
for (const hook of ctx.hooks.start) await hook()
clock.setWall(Date.UTC(2026, 0, 1, 12))
await clock.clockChanged()
await clock.advance(60_000)
```

## Plugin presets (`@nuxtbuilder/kit/eslint`, `/vitest`, `/tsconfig.plugin.json`)

Shared lint, TypeScript and test configurations for plugins, so a new plugin extends them
instead of copying them. Add `eslint`, `@eslint/js`, `typescript-eslint`, `typescript`,
`vitest` and `@types/node` as dev dependencies, then keep three thin files:

```js
// eslint.config.mjs: ESLint's and typescript-eslint's recommended rules
import pluginLintConfig from '@nuxtbuilder/kit/eslint'

export default pluginLintConfig
```

```ts
// vitest.config.ts: node tests in `src/**/*.test.ts`
import pluginTestConfig from '@nuxtbuilder/kit/vitest'

export default pluginTestConfig
```

```jsonc
// tsconfig.json: strict ES2022 options with Node types and no emit
{
  "extends": "@nuxtbuilder/kit/tsconfig.plugin.json",
  // `src/runtime` is type-checked by the app that installs the plugin (it needs Nuxt's generated types).
  "include": ["src", "*.ts", "*.mjs"],
  "exclude": ["src/runtime"]
}
```

`include` and `exclude` stay in the plugin's `tsconfig.json`, because TypeScript resolves them
relative to the file that declares them. The lint preset lints `.js` and `.ts` files only. The
plugin's `src/runtime`, `.vue` files included, is type-checked by the app that installs it:
`defineDesktopPlugin` adds it to the app's `nuxt typecheck` when the plugin sets `meta.url` (see
[Writing a plugin → Testing](../../docs/writing-a-plugin.md#testing)). To add to a preset, spread the lint preset
(`export default [...plugin, { rules: { ... } }]`) or merge the test preset
(`mergeConfig(plugin, defineConfig({ ... }))` from `vitest/config`).
See `plugins/hello` for a plugin that uses all three.
