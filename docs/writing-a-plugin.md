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
      pages/hello.vue               page, added with extendPages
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
import { addImportsDir, extendPages } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'

export default defineDesktopPlugin({
  meta: { id: 'hello', url: import.meta.url },
  main: { entry: './main.ts', channels: ['plugin:hello:greet'] },
  setup(_options, _nuxt, ctx) {
    ctx.addComponentsDir('./runtime/components')
    ctx.addServerRoute(`${ctx.apiPrefix}greeting`, './runtime/server/greeting.get.ts', { method: 'get' })
    extendPages((pages) => {
      pages.push({ name: 'hello', path: '/hello', file: ctx.resolve('./runtime/pages/hello.vue') })
    })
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
| `ctx.id`, `ctx.apiPrefix`, `ctx.componentPrefix`, `ctx.configKey` | Derived from the id: `hello`, `/api/_hello/`, `Hello`, `hello` |
| `ctx.resolve(...paths)` | Resolves paths against the plugin's own location; needs `meta.url` |
| `ctx.addServerRoute(route, handler, { method? })` | `addServerHandler` restricted to the namespace: `route` must start with `/api/_<id>/` and contain no `..`, otherwise it throws. `handler` is absolute or relative to `meta.url` |
| `ctx.addComponentsDir(dir)` | `addComponentsDir` with the PascalCase id as prefix, so `Greeting.vue` becomes `<HelloGreeting>` |
| `ctx.channel(name)` | Builds `plugin:<id>:<name>`; `name` must match `/^[a-z][a-zA-Z0-9-]*$/` |
| `ctx.addGeneralSettingsSection(component)` | Adds a Vue component as a section of Settings → General. `component` is absolute or relative to `meta.url`; an empty path throws |

Everything else stays plain `nuxt/kit`: the kit has no wrapper for pages or composables, so use
`extendPages` and `addImportsDir` directly, as above. The kit does not block other `nuxt/kit` calls.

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

export default defineDesktopMain(({ handle }) => {
  handle('plugin:hello:greet', (_event, name) => {
    const who = typeof name === 'string' && name.trim() !== '' ? name.trim() : 'world'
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
| `onStart(hook)` | Runs once every plugin has registered, with or without a window open. Start timers and other work there. Hooks run in manifest order and are awaited, each plugin within 10000 ms. A hook that throws, rejects or times out fails the startup like a failing registration |
| `onStop(hook)` | Runs when the app quits, inside the host's shutdown (bounded by its 5 s timeout, side by side with closing the Nitro server). Cancel timers and finish in-flight work. A failure is logged and does not stop the quit; a timeout is logged naming what was still closing (the plugin stop hooks or the Nuxt server). Only plugins whose start ran are stopped |
| `onResume(hook)` | Runs each time the system wakes from sleep. Re-sync and re-plan timers there: a timer does not account for the time the machine slept. A failure is logged |
| `tray.set(items)` | Shows `items` as the plugin's own group of the tray menu, replacing what it set before. Each item is `{ label, enabled?, click }`; a `click` that throws is caught and logged, naming the plugin |
| `tray.clear()` | Removes the plugin's group from the tray menu |
| `signIn(provider, options?)` | Signs the user in through the system browser (OAuth with PKCE, see below) and resolves with the tokens |
| `secrets.get(key)` / `secrets.set(key, value)` / `secrets.delete(key)` | The plugin's own encrypted string values (see below) |
| `storage.get(key)` / `storage.set(key, value)` / `storage.delete(key)` | The plugin's own plain JSON values, for state that is not secret (see below) |
| `alerts.open(route, data)` | Shows the plugin's alert window on `route`, an app path such as `/my-plugin/alert`, with `data` (see below). Reuses the alert when it is open. Throws for a route that is not an app path |
| `alerts.update(data)` / `alerts.close()` | Sends new `data` to the open alert, closes it. Both do nothing when no alert is open |
| `openExternal(url)` | Opens an `http:` or `https:` URL in the system browser. Rejects for any other URL and when the browser cannot be opened |

`handle`, `onStart`, `onStop` and `onResume` may only be called while `register` runs; afterwards
they throw. `tray`, `alerts`, `openExternal`, `signIn`, `secrets` and `storage` work at any time, from
`register`, a hook, a handler or a timer.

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

The tray menu belongs to the host: its own items (Open, Quit) come first, then one group per
plugin that set items, in manifest order, each after a separator. A plugin's `tray` is bound to its
id, so setting or clearing items changes only that plugin's group and never another plugin's. The
tray exists in background mode only (`desktop.backgroundMode`); elsewhere `tray` calls are accepted
and nothing is shown.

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
`{ accessToken, refreshToken?, expiresIn?, idToken?, scope?, tokenType? }`. Refreshing the
access token is up to the plugin (a `refresh_token` grant to the same token endpoint).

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

[`plugins/google-calendar`](../plugins/google-calendar/README.md#google-sign-in) is a full example:
it keeps the refresh token in `secrets`, refreshes it at start and on resume, clears the session
when the provider refuses the refresh, and offers sign-in again from the tray and Settings.

### Keeping plain state

`storage` keeps JSON values under keys, in the plugin's own namespace, for state that is not
secret and must survive a restart (which meetings were dismissed, the last sync time...). It is one
plain JSON file per plugin, `<userData>/plugin-storage/<plugin id>.json`, readable by the user only
(mode `0o600`) and written through a temporary file and a rename; calls are serialized per plugin. `set` takes anything
`JSON.stringify` keeps, `get` resolves with a fresh copy (or `undefined` for a missing key), and
deleting the last key removes the file. Nothing is encrypted: keep tokens in `secrets`. A file that
is not valid JSON makes `get` and `set` reject, naming the plugin; validate what `get` returns,
since an older version of the plugin may have stored another shape.

### Alert windows

`alerts` is the plugin's own alert window, for something the user must not miss, such as a
meeting about to start. The host owns the window: frameless, above every other window (the
`screen-saver` level, so full-screen apps included), visible on every workspace or Space, placed
in the middle of the display under the cursor and shown without taking keyboard focus. On macOS
it is a non-activating panel. Each plugin has at most one: `alerts.open` on an open alert sends it
the new data, and loads the new route if it changed, instead of opening another window.

The alert loads a page of the app on the app's own origin, so it is an ordinary page: the
trusted-sender check, the CSP and the channel allowlist apply as in the main window, and it
follows the user's appearance settings. Add the page with `extendPages` and `meta: { shell: false }`
so it renders without the app's sidebar:

```ts
extendPages((pages) => {
  pages.push({
    path: '/my-plugin/alert',
    file: ctx.resolve('./runtime/pages/alert.vue'),
    meta: { shell: false }
  })
})
```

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

- `main-contributions.mjs`: one entry per plugin with a lazy loader.

  ```js
  export default [
    { id: "hello", channels: ["plugin:hello:greet"], load: () => import("/abs/path/to/plugins/hello/src/main.ts") }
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
`before-quit` it runs the stop hooks, and on the system's `resume` event the resume hooks.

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

Degrade gracefully when `desktop` is `undefined`, as `useHello` does.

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
  `addImportsDir` and `extendPages` with spies. Install the module against a fake Nuxt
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
  `handlers` by channel, `hooks` (`start`, `stop`, `resume`), the last `trayItems`, the open
  `alert` (`route` and latest `data`, `undefined` once closed), `openedUrls`, and what `secrets`
  and `storage` hold (`secretValues`, `storedValues`; storage keeps JSON copies like the host).
  `signIn` rejects unless given. Pass any member in the overrides, such as a `vi.fn()` to assert
  on its calls or to make it fail; an overridden member records nothing.

Run them with `pnpm test` in the plugin. `src/runtime` is type-checked by the app that installs the
plugin (`pnpm typecheck` in `apps/quickstart`).
