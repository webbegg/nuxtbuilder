# Writing a plugin

A NuxtBuilder plugin is a Nuxt module created with `defineDesktopPlugin` from
`@nuxtbuilder/kit`. It can contribute pages, components, composables, Nitro API routes and Electron
main-process IPC handlers. The reference implementation is [`plugins/hello`](../plugins/hello); the
snippets below are taken from it. API details live in the [kit README](../packages/kit/README.md).

## Package layout

```
plugins/hello/
  package.json                      "exports": { ".": "./src/module.ts" }
  src/
    module.ts                       defineDesktopPlugin(...): the Nuxt module
    main.ts                         Electron main-process half (optional)
    runtime/
      pages/hello.vue               page, added with ctx.addPage
      components/Greeting.vue       component, <HelloGreeting>
      composables/useHello.ts       auto-imported composable
      server/greeting.get.ts        Nitro handler
    module.test.ts, main.test.ts    vitest, plain node
```

`package.json` needs `@nuxtbuilder/kit` as a dependency and `nuxt` (`^4.1.0`) as a peer dependency.
The package is consumed from source, so its `exports` point at the `.ts` files.

## The module

```ts
// src/module.ts
import { addImportsDir } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'

export default defineDesktopPlugin({
  meta: { id: 'hello', url: import.meta.url },
  main: { entry: './main.ts', channels: ['plugin:hello:greet', 'plugin:hello:greeted'] },
  setup(_options, _nuxt, ctx) {
    ctx.addComponentsDir('./runtime/components')
    ctx.addServerRoute(`${ctx.apiPrefix}greeting`, './runtime/server/greeting.get.ts', { method: 'get' })
    ctx.addPage('', './runtime/pages/hello.vue') // /hello
    addImportsDir(ctx.resolve('./runtime/composables'))
  }
})
```

`meta`:

- `id` (required): lowercase kebab-case, such as `my-notes`. It drives every namespace, and an
  invalid id throws when the plugin is defined.
- `url`: pass `import.meta.url`. It is required for `ctx.resolve` and for a relative `main.entry`, and
  it makes the plugin's directory a Tailwind source (see below).
- `configKey`: the `nuxt.config` key for the plugin options. Defaults to the camelCase id.
- `name` and `version` are optional; the module name defaults to `@nuxtbuilder/plugin-<id>`.

`defaults` and `moduleDependencies` work as in `defineNuxtModule`.

### The `ctx` argument

| Member | Behavior |
| --- | --- |
| `ctx.id`, `ctx.apiPrefix`, `ctx.pagePrefix`, `ctx.componentPrefix`, `ctx.configKey` | Derived from the id: `hello`, `/api/_hello/`, `/hello/`, `Hello`, `hello` |
| `ctx.resolve(...paths)` | Resolves paths against the plugin's own location; needs `meta.url` |
| `ctx.addServerRoute(route, handler, { method? })` | `addServerHandler` restricted to the namespace: `route` must start with `/api/_<id>/` and contain no `..`, otherwise it throws. `handler` is absolute or relative to `meta.url` |
| `ctx.addPage(path, file)` | Adds a page under `/<id>/` and returns its full path. `path` is relative to the prefix (`'notes'` is `/<id>/notes`, `''` is `/<id>`); an absolute path must already live under it. A path outside the prefix, or with `.` or `..` segments, throws, which fails the build. The page is named after its path (`<id>-notes`); `file` is absolute or relative to `meta.url` |
| `ctx.addAlertPage(path, file)` | `addPage` for the page an alert window shows: the same prefix and checks, and the page renders without the app shell (see [Alert windows](#alert-windows)) |
| `ctx.addComponentsDir(dir)` | `addComponentsDir` with the PascalCase id as prefix, so `Greeting.vue` becomes `<HelloGreeting>` |
| `ctx.channel(name)` | Builds `plugin:<id>:<name>`; `name` must match `/^[a-z][a-zA-Z0-9-]*$/` |
| `ctx.addGeneralSettingsSection(component)` | Adds a Vue component as a section of Settings → General. `component` is absolute or relative to `meta.url`; an empty path throws |
| `ctx.addSettingsSection(section, component)` | Adds a Vue component to the Settings section `section`: `'general'`, `'integrations'` (a connection to a service) or `'notifications'` (what notifies the user). Any other section, or an empty path, throws |

Everything else stays plain `nuxt/kit`: the kit has no wrapper for composables, so use
`addImportsDir` directly, as above. The kit does not block other `nuxt/kit` calls, `extendPages`
included, but only `ctx.addPage` and `ctx.addAlertPage` check the namespace.

### Plugin options

The plugin options are the plugin's `defaults` merged under the app's `nuxt.config[configKey]`.
`setup` gets them as its first argument. A plugin with a `main` half also gets them in the main
process, as `ctx.options` (`{}` when there are none), so the app passes values such as an OAuth
client from its own environment and the plugin names no environment variable:

```ts
// the app's nuxt.config.ts
myNotes: { apiKey: process.env.MY_NOTES_API_KEY }
```

They must be JSON-serializable: strings, numbers, booleans, `null`, arrays and plain objects
(`undefined` properties are dropped). Anything else, such as a function or a `Date`, fails the build
with a message naming the plugin and the option. They are written into the main bundle only, never
into the renderer, so they may hold a secret. `ctx.options` is typed as a JSON object: check each
value's type before using it.

### A section in Settings → General

A plugin with settings of its own adds them to Settings → General rather than a page of its own:

```ts
ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
```

The page shows the built-in settings (such as "Open at login") first, then each plugin's section in
the order the plugins are installed. Sections are loaded lazily and each one is wrapped in an error
boundary: a section that throws shows an error message in its place and leaves the rest of the page
working. `plugins/hello` adds one as an example.

### Tailwind

Tailwind v4 only scans the sources it is told about, and a plugin sits outside the app and its
layers. So `defineDesktopPlugin` registers the directory of `meta.url` as a Tailwind source: a
utility class used only inside the plugin, such as `ml-2` in `plugins/hello`, reaches the built CSS
with no setup. The framework writes the directories to `.nuxt/desktop/sources.css` and core's
`main.css` imports it. The whole directory is scanned recursively, so keep `meta.url` in the folder
that holds your components (`src/` for `plugins/hello`, the build output for a published package).
Without `meta.url` nothing is scanned and plugin-only classes are dropped, which is another reason to
always pass it.

## Main-process half

Declare it with the `main` option. `entry` is absolute or relative to `meta.url`, and `channels`
lists every IPC channel the module may handle, each written `plugin:<id>:<name>` with no duplicates.
Both are validated when the plugin is defined.

```ts
// src/main.ts
import { defineDesktopMain } from '@nuxtbuilder/kit/main'

export default defineDesktopMain(({ handle, push }) => {
  let greetings = 0
  handle('plugin:hello:greet', (_event, name) => {
    const who = typeof name === 'string' && name.trim() !== '' ? name.trim() : 'world'
    push('plugin:hello:greeted', { count: ++greetings })
    return `Hello, ${who}! This greeting came from the Electron main process.`
  })
})
```

- The default export is the register function; `defineDesktopMain` only types it. It may be async.
- Import from `@nuxtbuilder/kit/main`, not `@nuxtbuilder/kit`: the `/main` entry is Nuxt-free and
  safe to bundle into the main process. Keep `nuxt` imports out of this file.
- `handle(channel, handler)` accepts only declared channels, one handler per channel, and runs the
  trusted-sender check before every call. Arguments come from the renderer, so validate them.
- A plugin's main module and the npm packages it imports are bundled into the app's main process.

### The main-module context

`register` receives a `DesktopMainContext`. A plugin that only answers IPC uses `handle` alone;
the rest is optional.

| Member | Behavior |
| --- | --- |
| `handle(channel, handler)` | Answers a declared channel, behind the trusted-sender check (see above) |
| `push(channel, data)` | Sends `data` on a declared channel to the plugin's own open pages (see [Pushing to the plugin's pages](#pushing-to-the-plugins-pages)). Throws for an undeclared channel |
| `onStart(hook)` | Runs once every plugin has registered, with or without a window open. Start timers and other work there. Hooks run in manifest order and are awaited, each plugin within 10000 ms. A hook that throws, rejects or times out fails the startup like a failing registration |
| `onStop(hook)` | Runs when the app quits, inside the host's shutdown (bounded by its 5 s timeout, side by side with closing the Nitro server). Cancel timers and finish in-flight work. A failure is logged and does not stop the quit; a timeout is logged naming what was still closing (the plugin stop hooks or the Nuxt server). Only plugins whose start ran are stopped |
| `onResume(hook)` | Runs each time the system wakes from sleep. Re-sync and re-plan timers there: a timer does not account for the time the machine slept. A failure is logged |
| `onClockChange(hook)` | Runs when the wall clock jumps (set by the user or by network time) or the time zone changes, not as time passes normally. The host checks every 10 s, so a wake from sleep may run it once too. Re-plan wall-clock work there, as on `onResume`. A failure is logged |
| `tray.set(items)` | Shows `items` as the plugin's own group of the tray menu, replacing what it set before. Each item is `{ label, enabled?, click }`; a `click` that throws is caught and logged, naming the plugin |
| `tray.clear()` | Removes the plugin's group from the tray menu |
| `tray.setTitle(text)` | Shows `text` beside the tray icon in the macOS menu bar, such as a countdown; `''` takes it off. Other systems show none. Every plugin's title shows, in manifest order, joined with ` · `. Throws for anything but one line of at most 40 characters with no control characters |
| `signIn(provider, options?)` | Signs the user in through the system browser (OAuth with PKCE, see below) and resolves with the tokens |
| `secrets.get(key)` / `secrets.set(key, value)` / `secrets.delete(key)` | The plugin's own encrypted string values (see below) |
| `storage.get(key)` / `storage.set(key, value)` / `storage.delete(key)` | The plugin's own plain JSON values, for state that is not secret (see below) |
| `alerts.open(route, data, options?)` | Shows the plugin's alert window on `route`, a page of the plugin such as `/my-plugin/alert`, with `data` (see below). Reuses the alert when it is open. Throws for a route that is not an app path or is outside the plugin's pages (`/<id>` and below). `options` is `{ width?, height? }` in pixels or `{ fullscreen: true }` |
| `alerts.update(data)` / `alerts.close()` | Sends new `data` to the open alert, closes it. Both do nothing when no alert is open |
| `notify({ title, body?, onClick? })` | Shows an OS notification. Returns `false`, showing nothing, while the user has turned off Settings → Notifications → Desktop notifications or the system cannot show notifications; `true` once shown. `onClick` runs in the main process when the user clicks it (open what it is about with `openExternal`); a failure is logged. Throws for an empty `title`, a `body` that is not a string and an `onClick` that is not a function |
| `openExternal(url)` | Opens an `http:` or `https:` URL in the system browser. Rejects for any other URL and when the browser cannot be opened |
| `dataDirectory` | The absolute path of the plugin's own data directory, for files it keeps (see below) |
| `pickFolder(options?)` | Asks the user for a folder; resolves with its path, or `undefined` when the user cancels (see below) |
| `devSeed` | `true` when the plugin should load its development sample data (see [Development seed](#development-seed)) |
| `options` | The plugin options from the app's build (see [Plugin options](#plugin-options)) |
| `addAction(action)` | Adds an action the assistant may run (see [Actions for the assistant](#actions-for-the-assistant)) |
| `assistant` | Every plugin's actions and the app's pages, for the plugin that fills the assistant panel only |

`handle`, `addAction`, `onStart`, `onStop`, `onResume` and `onClockChange` may only be called while `register`
runs; afterwards they throw. `push`, `tray`, `alerts`, `notify`, `openExternal`, `signIn`, `secrets`,
`storage`, `dataDirectory`, `pickFolder` and `options` work at any time, from `register`, a hook, a
handler or a timer.

```ts
export default defineDesktopMain(({ onStart, onStop, onResume, tray }) => {
  let timer: ReturnType<typeof setInterval> | undefined
  const sync = (): void => {
    /* fetch, then update the tray */
    tray.set([{ label: 'Sync now', click: sync }])
  }
  onStart(() => {
    sync()
    timer = setInterval(sync, 90_000)
  })
  onResume(sync)
  onStop(() => clearInterval(timer))
})
```

Start work in `onStart` rather than awaiting it there: the window (or the tray) appears only once
every start hook has finished.

For work tied to a wall-clock time (a reminder at 9:00), schedule through the kit's timer seam
(`DesktopTimers`, with `nodeTimers` as the real one) and re-plan from the wall clock on `onResume`
and `onClockChange`: timers count awake time only. The kit's `fakeClock` then drives the timers and
the clock changes in tests. See the [kit README](../packages/kit/README.md#desktoptimers-and-nodetimers-nuxtbuilderkitmain).

The tray menu belongs to the host: its own items (Open, Quit) come first, then one group per
plugin that set items, in manifest order, each after a separator. A plugin's `tray` is bound to its
id, so setting or clearing items changes only that plugin's group and never another plugin's. The
tray exists in background mode only (`desktop.backgroundMode`); elsewhere `tray` calls are accepted
and nothing is shown. When several parts of a plugin each own some items, split the group with the
kit's `createTrayParts(tray)`: each tray part sets and clears only its own items, in a stable order.

### Actions for the assistant

An action is something the plugin lets the assistant do for the user, such as listing their
tickets (ADR 0009). Add it while `register` runs, often next to the channel the page calls, and
have both call the same function:

```ts
import { defineAction, defineDesktopMain } from '@nuxtbuilder/kit/main'
import { z } from 'zod'

export default defineDesktopMain(({ handle, addAction }) => {
  handle('plugin:jira:tickets', () => listTickets())
  addAction(defineAction({
    name: 'tickets',
    title: 'List my Jira tickets',
    description: 'The Jira tickets assigned to the user that are not done: key, summary, status and URL.',
    input: z.object({}),
    readOnly: true,
    run: () => listTickets()
  }))
})
```

- `description` is written for the model: say when to use the action, what it returns and what
  each field means (Zod's `.describe()`).
- `input` is the schema: `run` gets the parsed value, and input the schema refuses never reaches it.
- `run`'s second argument has a `signal` that aborts when the user stops the reply. Pass it to
  `fetch` and other slow work, so that work stops too.
- `readOnly: true` says the action changes nothing, so the assistant runs it without asking. Leave it
  out for anything that changes data or sends something. The assistant (ai-chat) then shows an
  approval card with the action and its input before each run.
- What `run` returns goes to the model as JSON. Keep it small, leave secrets out, and remember it
  may hold text other people wrote, such as a ticket's description.
- The plugin depends on `zod` itself; the kit only needs an object with `shape` and `safeParse`.

In a test, `fakeDesktopMainContext().runAction(name, input)` runs an added action with its input
checked, as the host does.

### Development seed

To see a plugin's UI without its real data source, give it sample data behind `ctx.devSeed`. The
framework's `NUXTBUILDER_DEV_SEED` variable lists the plugin ids to seed, comma-separated:

```bash
NUXTBUILDER_DEV_SEED=my-notes pnpm dev
```

`ctx.devSeed` is `true` for a listed plugin, and always `false` in a packaged app, so sample data
never reaches users. The data itself stays in the plugin; do not add a seed variable of your own.

### Signing in and keeping secrets

`signIn(provider)` runs an OAuth 2.0 authorization-code sign-in in the user's normal browser, so
they use their existing session and password manager. `provider` is a `DesktopSignInProvider`:

| Field | Meaning |
| --- | --- |
| `authorizationEndpoint`, `tokenEndpoint` | The provider's endpoints |
| `clientId`, `clientSecret?` | A "desktop" (native) client. Its secret, when the provider requires one, is not confidential |
| `scopes` | Joined with spaces into `scope` |
| `authorizationParams?` | Extra query parameters, such as Google's `{ access_type: 'offline', prompt: 'consent' }` for a refresh token. They cannot replace the parameters the host sets |

The host listens once on `127.0.0.1` on a random port (`redirect_uri` is
`http://127.0.0.1:<port>/callback`), opens the authorization URL with PKCE (`S256`) and a random
`state`, and waits. When the browser comes back, the tab shows "You are signed in. You can return
to <app name> and close this tab.", the code is exchanged for tokens, and `signIn` resolves with
`{ accessToken, refreshToken?, expiresIn?, idToken?, scope?, tokenType? }`. `signIn` does not
refresh the access token; to stay signed in, use the kit's OAuth session (below).

`signIn` rejects with an error whose `code` (`DesktopSignInErrorCode`) says why: `timeout` (not
finished within 5 minutes), `denied` (the provider redirected with an error, such as a refused
consent), `state-mismatch` (the redirect did not carry the `state` that was sent; the code is never
exchanged), `invalid-response` (no code), `token-exchange` (the token endpoint failed or answered
with an error, which is in the message), `browser` (it could not be opened), `loopback` or
`cancelled` (the `signal` passed as `signIn(provider, { signal })` aborted). Every outcome closes
the listener, so calling `signIn` again starts a fresh flow. To let the user start over while a
sign-in is pending (a closed browser tab never redirects), abort the pending one's signal and call
`signIn` again.

`secrets` stores strings under keys, in the plugin's own namespace: one file per plugin,
`<userData>/secrets/<plugin id>.bin`, encrypted with Electron `safeStorage` (the macOS Keychain,
Windows DPAPI, or the Linux secret service or KWallet). A plugin cannot read another plugin's
values. When the OS offers no encryption, including Linux's `basic_text` fallback (a key built into
Chromium), `set` rejects and nothing is written: secrets are never stored in plaintext. `get` of a
missing key resolves with `undefined`; deleting the last key removes the file.

```ts
export default defineDesktopMain(({ signIn, secrets }) => {
  async function connect(): Promise<void> {
    const tokens = await signIn({
      authorizationEndpoint: 'https://accounts.example.com/authorize',
      tokenEndpoint: 'https://accounts.example.com/token',
      clientId: 'my-desktop-client',
      scopes: ['openid', 'email']
    })
    await secrets.set('session', JSON.stringify(tokens))
  }
  /* call connect() from a tray item or a handler */
})
```

To keep the user signed in, build an OAuth session with `createOAuthSession(ctx, { provider, client })`
from `@nuxtbuilder/kit/main` rather than handling tokens yourself. It stores the refresh token in
`secrets`, refreshes the access token before it expires (one refresh shared by concurrent callers,
with a timeout), signs out when the provider rejects the refresh grant, keeps the session on a
transient failure, restarts a pending sign-in, and reports the account as `unconfigured`,
`signed-out`, `signing-in` or `signed-in`. The plugin supplies the provider's endpoints, scopes, how
to read the identity, and an optional revoke step. See the
[kit README](../packages/kit/README.md#createoauthsessionctx-options-nuxtbuilderkitmain).
[`plugins/google-calendar`](../plugins/google-calendar/README.md#google-sign-in) is a full example,
with sign-in offered from the tray and Settings.

### Keeping plain state

`storage` keeps JSON values under keys, in the plugin's own namespace, for state that is not
secret and must survive a restart (which meetings were dismissed, the last sync time...). It is one
plain JSON file per plugin, `<userData>/plugin-storage/<plugin id>.json`, readable by the user only
(mode `0o600`) and written through a temporary file and a rename; calls are serialized per plugin. `set` takes anything
`JSON.stringify` keeps, `get` resolves with a fresh copy (or `undefined` for a missing key), and
deleting the last key removes the file. Nothing is encrypted: keep tokens in `secrets`. A file that
is not valid JSON makes `get` and `set` reject, naming the plugin; validate what `get` returns,
since an older version of the plugin may have stored another shape.

### Pushing to the plugin's pages

`push(channel, data)` is the push channel: the main module sends events to the plugin's pages
instead of waiting for them to ask, for example to stream a reply as it arrives. A page listens
with `window.desktop.onPush(channel, listener)`, which returns the unsubscribe function; call it
when the page unmounts.

- `channel` is one of the plugin's declared channels (`main.channels`), the same list `handle` uses.
  `push` throws for any other channel. A channel may be pushed on without being handled.
- The host sends the push to every window, alert windows included, whose page is one of the
  plugin's own pages (`/<id>` and below) on the app's origin. Other windows, and pages of other
  plugins, never receive it. With no such window open, the push does nothing.
- `onPush` throws for a channel no plugin declared, and for a channel of a plugin other than the
  one whose page is shown, so a page can only listen to its own plugin. A push that arrives after
  the window moved to another plugin's page is dropped.
- `data` must survive structured cloning (plain objects, arrays, strings, numbers). The listener
  gets `data` only, never the IPC event. Validate it like any data from another process.
- Nothing is kept: a page gets only the pushes sent while it listens. Subscribe before asking for
  work that pushes, and serve what a page needs on load through a `handle` channel.

```ts
// main.ts: declare both channels in `main.channels`
export default defineDesktopMain(({ handle, push }) => {
  handle('plugin:my-plugin:start', (_event, id) => {
    if (typeof id !== 'string') throw new Error('Invalid id')
    for (const chunk of work(id)) push('plugin:my-plugin:progress', { id, chunk })
  })
})
```

```ts
// runtime/pages/progress.vue (<script setup>)
const desktop = useDesktop()
const chunks = ref<string[]>([])
let stop: (() => void) | undefined
onMounted(() => {
  stop = desktop?.onPush('plugin:my-plugin:progress', (data) => {
    const chunk = (data as { chunk?: unknown } | null)?.chunk
    if (typeof chunk === 'string') chunks.value.push(chunk)
  })
  void desktop?.invoke('plugin:my-plugin:start', 'job-1')
})
onUnmounted(() => stop?.())
```

The hello plugin pushes the number of greetings on `plugin:hello:greeted` after each greeting, and
its page shows it.

### Keeping files and asking for a folder

`dataDirectory` is the absolute path of the plugin's own folder for files it keeps, such as caches
or git worktrees: `<userData>/plugin-data/<plugin id>`, inside the app's data folder. The host
creates it, readable by the user only (mode `0o700`), before `register` runs, and keeps what is in
it across runs and updates. No other plugin gets the same folder. If the host cannot create it, the
plugin fails to register and the app reports a startup error naming the plugin.

`pickFolder(options?)` opens the system's folder dialog (over the focused window, when there is
one) and lets the user choose a folder or create one. `options` is `{ title?, defaultPath? }`. It
resolves with the chosen folder's absolute path, or with `undefined` when the user cancels.
Neither needs an import of `electron`:

```ts
import { join } from 'node:path'

export default defineDesktopMain(({ handle, dataDirectory, pickFolder }) => {
  const cacheFile = join(dataDirectory, 'cache.json') // read and write it with node:fs
  handle('plugin:my-plugin:link-folder', async () => {
    const folder = await pickFolder({ title: 'Link a folder' })
    return folder ?? null // null: the user cancelled
  })
})
```

### Shipping a program outside the asar

A program the main module spawns (such as `plugins/ai-chat`'s agent program) cannot run from
inside the asar. Ship it with a packaging hook: name a module in the plugin's `package.json`,

```json
{ "nuxtbuilder": { "packaging": "./src/packaging.ts" } }
```

whose default export gets the build machine's `{ platform, arch }` and returns `[{ from, to }]`.
The host packaging preset copies each file to `resources/plugins/<package name>/<to>`, outside
the asar, where the main module finds it under `process.resourcesPath`. The
[electron README](../packages/electron/README.md) (packaging notes) has the rules.

### Alert windows

`alerts` is the plugin's own alert window, for something the user must not miss, such as a
meeting about to start. The host owns the window: frameless, above every other window (the
`screen-saver` level, so full-screen apps included), visible on every workspace or Space, placed
in the middle of the display under the cursor and shown without taking keyboard focus. On macOS
it is a non-activating panel. Each plugin has at most one: `alerts.open` on an open alert sends it
the new data, and loads the new route if it changed, instead of opening another window.

The alert loads a page of the app on the app's own origin, so it is an ordinary page: the
trusted-sender check, the CSP and the channel allowlist apply as in the main window, and it
follows the user's appearance settings. Add the alert page with `ctx.addAlertPage` in `setup`: it
lives under the plugin's prefix and renders without the app shell (`meta: { shell: false }`):

```ts
ctx.addAlertPage('alert', './runtime/pages/alert.vue') // /my-plugin/alert
```

`alerts.open` refuses a route outside the plugin's pages, so one plugin cannot open another
plugin's page. `alerts.open(route, data, { width, height })` sets the window size in pixels when
the alert opens (an open alert keeps its size). Each dimension left out is the default 420 × 360,
the host keeps it within 280–960 wide and 160–800 high, and a dimension that is not a finite number
throws.

`alerts.open(route, data, { fullscreen: true })` covers the whole display under the cursor instead,
the macOS menu bar included, still above everything and without taking focus. The window is
transparent over a native blur of the desktop (vibrancy on macOS, acrylic on Windows; Linux has no
blur), so the page paints its own translucent background, such as the theme's background color at
partial opacity. It is a window sized to the display, not native fullscreen, so it opens no Space
of its own. Fullscreen takes no width or height: giving one throws, and so does a `fullscreen` that
is not a boolean. An open alert keeps the mode it opened with.

`data` must survive structured cloning (plain objects, arrays, strings, numbers). The page gets the
data of `open` and of every later `update` through `window.desktop.onAlertData`: the host sends the
latest data once the page has loaded, and a listener that subscribes after that gets it right away.
A page may also read the current data through one of the plugin's own channels.
`useAlertData(channel)` from the core layer does both, and keeps pushed data over an older read:

```ts
// main.ts
export default defineDesktopMain(({ handle, onStart, alerts, openExternal }) => {
  let data = { meetings: [] as Meeting[] }
  handle('plugin:my-plugin:alert', () => data)
  handle('plugin:my-plugin:join', (_event, id) => openExternal(linkOf(id)))
  onStart(() => {
    data = { meetings: dueMeetings() }
    alerts.open('/my-plugin/alert', data)
  })
})
```

```vue
<!-- runtime/pages/alert.vue -->
<script setup lang="ts">
const { data, error } = useAlertData<{ meetings: Meeting[] }>('plugin:my-plugin:alert')
</script>
```

Keep what the page must not choose, such as the URL a button opens, in the main process, and
let the page send an id: `openExternal` already refuses anything but `http(s)`, but only the main
module knows which links are legitimate. [`plugins/google-calendar`](../plugins/google-calendar)
is a complete example.

### What the build generates

At `nuxt prepare`, `nuxt dev` and `nuxt build`, the collector in `@nuxtbuilder/core` writes three
files into the app's `.nuxt/desktop/`:

- `main-contributions.mjs`: one entry per plugin with a lazy loader, and the plugin options as
  JSON data when there are any (this file goes into the main bundle only).

  ```js
  export default [
    { id: "hello", channels: ["plugin:hello:greet", "plugin:hello:greeted"], load: () => import("/abs/path/to/plugins/hello/src/main.ts") }
  ]
  ```

- `channels.mjs`: the frozen list of all declared channels (data only; the preload inlines it as its
  allowlist).
- `channels.d.ts`: the `DesktopChannel` union of those channels (`never` when there are none).

Plugin ids and channels must be unique across the app's plugins; the build fails otherwise.

Next to them, `app-config.mjs` holds the app's own `desktop` section of `nuxt.config` (background
mode, tray icon and tooltip, open at login). Plugins do not write to it.

### What the main process does with it

For each plugin, in manifest order, the main process calls `load()` and then `register(ctx)` and
waits for it:

- Handlers are buffered and handed to `ipcMain` only after `register` has settled, so a plugin that
  fails registers nothing. Calling `handle` after that point throws.
- Loading plus registering must finish within 10000 ms (default).
- Any failure aborts startup, with an error that names the plugin: the module throws while loading,
  `register` throws or rejects, the default export is not a function, the plugin handles an
  undeclared channel or the same channel twice, or the timeout elapses. The app shows an error dialog, closes the Nitro server
  and exits with code 1. Later plugins are not registered.

Once every plugin has registered, the main process runs the start hooks. A failing start hook
shows the same "Unable to start the application" dialog, stops the plugins that already started,
closes the Nitro server and exits with code 1. Then the window (or the tray) appears. On
`before-quit` it runs the stop hooks, on the system's `resume` event the resume hooks, and when it
notices a wall-clock jump or a time zone change the clock-change hooks.

In an app that runs in background mode (`desktop.backgroundMode`), no window opens at start: the
app lives in a tray owned by the host (Open, Quit) and the main window opens only from the tray or
a second launch. Plugin main modules still load and register at startup, so main-process code runs
without any window; a plugin's pages are only reached once the user opens the main window.

## Calling the plugin from the renderer

The app is a SPA, so page code runs in the renderer. Reach the back end two ways:

- HTTP: `$fetch('/api/_hello/greeting')`, served by Nitro in `nuxt dev` and inside the packaged app.
  Keep Nitro handlers free of Electron APIs: Nitro only runs inside the main process in production.
- IPC: `useDesktop()` (from `@nuxtbuilder/core`) returns `window.desktop`, or `undefined` outside
  Electron (a plain browser tab, SSR). Then `desktop.invoke(channel, ...args)` returns a promise.
  `channel` is typed as the app's generated `DesktopChannel`, so a typo fails type-checking, and the
  preload rejects any channel outside the allowlist at runtime.

```ts
const desktop = useDesktop()
const text = desktop ? String(await desktop.invoke('plugin:hello:greet', 'Ada')) : undefined
```

Degrade gracefully when `desktop` is `undefined`, as `useHello` does. To receive what the main
module pushes, `desktop.onPush(channel, listener)` returns the unsubscribe function (see
[Pushing to the plugin's pages](#pushing-to-the-plugins-pages)). For the path of a file the user
dropped on the page, `desktop.pathForFile(file)` answers it without IPC (`''` for a `File` the page
built itself); hand it to the main module on a declared channel and check it there (see the
[kit README](../packages/kit/README.md#paths-of-dropped-files-windowdesktoppathforfile)).

## Adding a plugin to an app

1. Add the dependency to the app's `package.json`, for example
   `"@nuxtbuilder/plugin-hello": "workspace:*"` in `devDependencies` (see `apps/quickstart`; keeping
   it a dev dependency keeps it out of the asar, since main is bundled).
2. List it in `modules` in the app's `nuxt.config.ts`:

   ```ts
   export default defineNuxtConfig({
     extends: ['@nuxtbuilder/core'],
     modules: ['@nuxtbuilder/plugin-hello']
   })
   ```

3. Run `pnpm install`, then `pnpm dev`. The app's `electron.vite.config.ts` needs no change.

## Testing

`plugins/hello` runs plain node tests (`environment: 'node'`), with no Nuxt or Electron:

- Module test: `vi.mock('nuxt/kit', ...)` replaces `addServerHandler`, `addComponentsDir`,
  `addImportsDir` and `extendPages` (which `ctx.addPage` calls) with spies. Install the module against a fake Nuxt
  (`await hello({}, { options: {}, hook } as unknown as Nuxt)`) and assert what it registered:
  routes, component prefix, page, and that every referenced file exists on disk. Invoke the
  captured `desktop:main-contributions` hook with an array to check the contribution (`id`,
  absolute `entry`, `channels`).
- Main test: call the default export with `fakeDesktopMainContext()` from
  `@nuxtbuilder/kit/testing`, then call the handlers it recorded directly, including with
  untrusted arguments. Check that the channels it handles match the ones the module declares.

  ```ts
  import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
  import register from './main'

  const ctx = fakeDesktopMainContext({ signIn: async () => ({ accessToken: 'token' }) })
  await register(ctx)
  for (const hook of ctx.hooks.start) await hook()
  await ctx.handlers.get('plugin:hello:greet')!(event, 'Ada')
  ```

  The fake works in memory with no test runner or Electron, and records what the plugin did:
  `handlers` by channel, `hooks` (`start`, `stop`, `resume`, `clockChange`), the `pushed` events in
  order (`{ channel, data }`, `data` a structured clone like the host sends), the last `trayItems`,
  the open `alert` (`route`, latest `data`, and `size` and `fullscreen` when they were given, `undefined` once closed),
  `openedUrls`, and what `secrets` and `storage` hold (`secretValues`, `storedValues`; storage keeps
  JSON copies like the host). `signIn` rejects unless given, `devSeed` is `false` and `options` is
  `{}` unless given. `pickFolder` answers from `ctx.folderPicks`, a queue the test fills
  (`ctx.folderPicks.push('/projects/app')`; `undefined` stands for a cancel, and an empty queue
  answers as a cancel). `dataDirectory` is a path that does not exist unless given: pass a real
  folder, such as one from `mkdtemp`, as `{ dataDirectory: tmp }` to let the plugin write files. Pass any member in the overrides, such as a `vi.fn()` to assert on its calls or
  to make it fail, or `{ devSeed: true }` or `{ options: { ... } }`; an overridden member records
  nothing.

  `fakeDesktopMainContext(overrides, options)` also takes:

  | Option | What it does |
  | --- | --- |
  | `secretValues` | The `Map<string, string>` behind `secrets`. Give two contexts the same map to share the data, as two instances of a plugin would across a restart |
  | `storedValues` | The same for `storage`, a `Map<string, unknown>` |
  | `spy` | A spy factory, such as `vi.fn`, that wraps each `secrets` and `storage` method, so a test can count, inspect and replace their calls. The methods keep working on the maps |
  | `clock` | A `fakeClock(start)` whose `clockChanged()` runs this context's `onClockChange` hooks |

  ```ts
  import { fakeClock, fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'

  const storedValues = new Map<string, unknown>([['handled', ['standup']]])
  const clock = fakeClock(Date.UTC(2026, 0, 1, 9))
  const ctx = fakeDesktopMainContext({}, { storedValues, spy: vi.fn, clock })
  vi.mocked(ctx.storage.set).mockRejectedValueOnce(new Error('read-only disk'))
  await createReminders({ timers: clock.timers, now: clock.now })(ctx) // the kit README's timer example
  for (const hook of ctx.hooks.start) await hook()
  await clock.advance(60_000) // due timers fire in order
  clock.setWall(Date.UTC(2026, 0, 1, 12))
  await clock.clockChanged() // runs the onClockChange hooks
  ```

  The [kit README](../packages/kit/README.md#fakeclock-nuxtbuilderkittesting) lists every
  `fakeClock` member.

Run them with `pnpm test` in the plugin. The plugin's own `typecheck` skips `src/runtime`, which
needs Nuxt's generated types, and the lint preset lints `.js` and `.ts` files only. The app that
installs the plugin type-checks `src/runtime` instead: `defineDesktopPlugin` adds it, `.vue` files
(pages, components, Settings sections) included, to the app's `nuxt typecheck` (such as
`pnpm --filter quickstart typecheck`). That needs `meta.url`, and the plugin's pages and components
under `src/runtime`. It leaves out `runtime/server` (Nitro code, as Nuxt does for modules) and a
plugin installed from `node_modules`, which Nuxt excludes. Nuxt UI's types come from the app's
alias, `#ui/types`, so the plugin needs no Nuxt UI of its own. The kit's plugin presets
(`@nuxtbuilder/kit/eslint`, `/vitest`, `/tsconfig.plugin.json`) give a new plugin the same lint, test
and TypeScript settings; see the [kit README](../packages/kit/README.md#plugin-presets-nuxtbuilderkiteslint-vitest-tsconfigpluginjson).
