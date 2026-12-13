# @nuxtbuilder/electron

Electron main process, sandboxed preload and electron-vite config factory for NuxtBuilder apps. This
package is a library: it has no `dev`/`build` scripts of its own. The app package owns the Electron
config, the build scripts and the packaging; `apps/quickstart` is the reference.

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
# at the workspace root
$ pnpm install
```

### Development

From the workspace root, `pnpm dev` runs `apps/quickstart`'s `dev` script, `nuxtbuilder dev` (see
[Script CLI](#script-cli-nuxtbuilder)): `nuxt prepare`, then `nuxt dev` and `electron-vite dev`
together (`pnpm dev:nuxt` and `pnpm dev:electron` run them separately). The main process loads
`NUXT_DEV_URL` (default `http://localhost:3000`) once the server answers. `electron-vite dev` needs
the generated manifest, which `nuxt prepare` writes; `dev:electron` alone does not run it.

### Run driver for agents (`nuxtbuilder-run`)

`nuxtbuilder-run` (a bin of this package) launches and drives an app in dev: `up` starts
`nuxt dev` and `electron-vite dev` in the background with the Chrome DevTools Protocol (CDP)
enabled, and every other command connects to the running renderer, does one thing, and exits. No
REPL, no Playwright: only Node built-ins (Node 22.18 or newer). Each app's run skill wraps it
(`apps/*/.claude/skills/run-*`).

It drives the app in the working directory, so run it from the app package (or set `APP_DIR`):

```bash
cd apps/<app>
dr() { pnpm exec nuxtbuilder-run "$@"; }   # zsh does not word-split a command kept in a variable
dr up          # ~25s; repairs a missing Electron binary first
dr ss 01-home  # then read the screenshot
dr down
```

| command                          | what it does                                                                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `up`                             | repair the Electron binary if missing, start `nuxt dev`, wait for HTTP 200, start `electron-vite dev --remoteDebuggingPort 9333`, wait until `#__nuxt` is mounted (or, for a background app, until the host logs `[tray] registered`) |
| `down`                           | SIGTERM, then SIGKILL, each process group; leaves no Electron behind                                                                                                                                                                        |
| `status`                         | process groups, dev server, renderer page title and URL, tray, Electron main process pid                                                                                                                                                    |
| `ensure-electron`                | only the Electron binary repair                                                                                                                                                                                                             |
| `windows`                        | list the open renderer windows (`0 window(s)` for a background app in the tray)                                                                                                                                                             |
| `open`                           | launch the app a second time (`pnpm exec electron .`): a background app's running copy opens its main window and the second copy exits                                                                                                     |
| `ss [name]`                      | renderer screenshot                                                                                                                                                                                                                         |
| `url`                            | current renderer URL                                                                                                                                                                                                                        |
| `goto <path>`                    | client-side navigation through the Nuxt router                                                                                                                                                                                              |
| `text [css]`                     | `innerText` of the selector (default `body`)                                                                                                                                                                                                |
| `click <css>` / `click-text <t>` | DOM click; `click-text` matches `a, button, label, [role]`, exact text first, then contains                                                                                                                                                 |
| `eval <js>`                      | evaluate in the renderer, promises awaited, prints JSON (e.g. `window.desktop.ping()` gives `"pong"`)                                                                                                                                       |
| `invoke <channel> [json-arg...]` | `window.desktop.invoke(...)`: goes through the preload allowlist and the main-process trusted-sender guard, like plugin code does                                                                                                           |
| `console [ms]`                   | reload the page and print console messages and exceptions for `ms` (default 5000)                                                                                                                                                           |
| `logs [nuxt\|electron] [lines]`  | tail a process log                                                                                                                                                                                                                          |

Environment:

- `APP_DIR`: the app to drive (default: the working directory).
- `PAGE`: renderer commands drive the first window on the Nuxt origin; with several windows open
  (such as an alert window next to the main window), `PAGE=/some/path` drives the first window
  whose path starts with that value.
- `NUXT_DEV_URL` (default `http://localhost:3000`) and `CDP_PORT` (default `9333`). To run next
  to another `pnpm dev` (another worktree), move all three ports:
  `NUXT_PORT=3012 NUXT_DEV_URL=http://localhost:3012 CDP_PORT=9342 dr up`, and pass the same
  `NUXT_DEV_URL` and `CDP_PORT` to every later command.
- `SCREENSHOT_DIR` (default `$TMPDIR/<app>-shots/`) and `NUXTBUILDER_RUN_DIR` (logs and pid
  state; default `$TMPDIR/<app>-run/`).
  `<app>` is the app directory's name. Every command prints absolute paths.

An app with `desktop.backgroundMode` starts with no window. `up` then waits for the host's
`[tray] registered` log line and prints `electron: running in the tray, 0 window(s)`. Every
renderer command needs a window: run `open` first (a second launch, which the single-instance
lock turns into "open the main window"). Closing that window (`eval 'window.close()'`) leaves the
app running in the tray.

Gotchas:

- **Electron binary silently missing on Node 26.** Electron's `install.js` finds its cached
  zip, then exits 0 without unpacking `Electron.app` or writing `path.txt`, so electron-vite
  fails with `Error: Electron uninstall`. `up`/`ensure-electron` falls back to
  `ditto -x -k <cached zip> node_modules/electron/dist` (macOS cache:
  `~/Library/Caches/electron/<hash>/`) and writes `path.txt` itself. Every `pnpm install` that
  changes the workspace re-runs Electron's postinstall and removes the binary again, so run
  `ensure-electron` after installing.
- **Electron ignores SIGTERM.** pnpm and electron-vite exit, and Electron stays running with no
  parent. `down` waits on the whole process group and SIGKILLs what's left. Strays:
  `pgrep -fl Electron.app/Contents/MacOS/Electron`.
- **Desktop screenshots of the window are unreliable** (`screencapture` showed an empty dark
  frame while the DOM had the full UI). `ss` captures the renderer through CDP, so it doesn't
  depend on window focus or the screen-recording permission.
- **`ERROR: http://localhost:3000 is already served by another process`**: a `pnpm dev` is
  already running. Stop it (and any stray Electron), then `up`.

Tests: `src/cli/run-driver.test.ts` covers the commands that need no running app,
`src/cli/run-driver-cdp.test.ts` drives the bin against a fake CDP renderer (e.g. `goto` while the
Nuxt app is still mounting); driving a real app is checked by hand through the apps' run skills.

### Script CLI (`nuxtbuilder`)

`nuxtbuilder` (a bin of this package, `bin/nuxtbuilder.mjs` over `src/cli/scripts.mts`) has one
command per package script of an app, so an app's scripts are `"<name>": "nuxtbuilder <name>"`:
`dev`, `dev:nuxt`, `dev:electron`, `start`, `build`, `build:nuxt`, `build:electron`,
`build:unpack`, `build:win`, `build:mac`, `build:linux`, `preview`, `postinstall`, `lint` and
`typecheck`. `nuxtbuilder help` lists them with what each runs; the
[quickstart README](../../apps/quickstart/README.md#scripts) documents them. The CLI runs the app's
own tools from the PATH a package script provides, stops at the first failing tool and exits with
its code, passes extra arguments to the last tool (to both dev processes for `dev`), and passes
`SIGINT`/`SIGTERM` on to the running tools. `dev` runs `nuxt prepare` to the end first, then
`nuxt dev` and `electron-vite dev` side by side with prefixed output, like `pnpm run --parallel`.

Tests: `src/cli/scripts.test.ts` (commands, ordering, exit codes, signals, with a fake spawn) and
`src/cli/scripts-bin.test.ts` (the bin as a process, with stand-in tools on the PATH).

### Build

An app package builds in this order (`apps/quickstart`: `pnpm build:unpack`, `build:linux|win|mac`):

1. `nuxtbuilder build:nuxt` (or the `nuxtbuilder-build-nuxt` bin) runs `nuxt build` in the app
   with `NUXT_DESKTOP=1`, so Nitro uses the `electron` preset (`packages/core/presets/electron`).
2. `electron-vite build` compiles main and preload into `out/` using `electron.vite.config.ts`.
3. `electron-builder` packs `out/` into the asar and ships the app's `.output` as `resources/nuxt`
   (`extraResources`).

The preset's `server/index.mjs` does not listen on import; it exports `start({ host, port })`. At
startup the main process dynamically imports it and calls `start()` on `127.0.0.1` with an
OS-assigned port; the window loads the returned URL. A plain `nuxt build` lacks `start()` and is
rejected with a clear startup error.

Packaging notes for an app package:

- Keep Electron-only tooling and every package that ends up bundled (`nuxt`, `@nuxtbuilder/*`,
  `electron`, `electron-builder`, `electron-vite`) in `devDependencies`: electron-builder copies
  `dependencies` into the asar. Main is bundled by electron-vite, including `@electron-toolkit/utils`.
- `electron-builder.yml` extends the base packaging config and keeps only the app's identity
  (`appId`, `productName`, executable names) and anything app-specific:

  ```yaml
  extends: node_modules/@nuxtbuilder/electron/src/builder/base-config.ts
  appId: com.acme.notes
  productName: Notes
  ```

  The base (`src/builder/base-config.ts`) sets the output folders (`dist/`, icons in `build/`),
  packs only `files: [out/**]` plus the files listed in `<app>/.nuxt/desktop/packaged-files.json`
  (the tray icon, written by `@nuxtbuilder/core`), and ships `.output` as `resources/nuxt`, where
  the host starts the bundled server. electron-builder merges the app's file over it: objects
  deeply, `files` by concatenation; any other list the app sets replaces the base's. Run
  `nuxt prepare` (or `nuxt build`) before packaging; without the generated list the base fails
  with a message saying so.
- A plugin ships files the packaged app needs outside the asar (a program it spawns, which cannot
  run from inside the asar) through a packaging hook: its `package.json` names a module in
  `nuxtbuilder.packaging`, whose default export gets the build machine's `{ platform, arch }` and
  returns `[{ from, to }]` (`from` absolute, `to` relative). The base imports the hook of every
  installed package the app lists in its `package.json` (`dependencies`, `devDependencies`,
  `optionalDependencies`) and ships each file as `resources/plugins/<package name>/<to>`, where the
  plugin's main code finds it under `process.resourcesPath`. A hook that throws fails the packaging;
  a `to` outside the plugin's folder is rejected. Hooks see the build machine, not the
  electron-builder target: package for another platform or architecture on that platform.
- `package.json` needs `main` (`./out/main/index.cjs`), `productName` (it names the executable and
  Electron's `userData` directory), and `version`.

### Plugin IPC and the electron-vite config

Plugins contribute main-process handlers through a manifest that `@nuxtbuilder/core` generates in
the Nuxt app (`<app>/.nuxt/desktop/`, written by `nuxt prepare`, `nuxt dev` and `nuxt build`).
`defineDesktopConfig` (`@nuxtbuilder/electron/vite`) wires it into the electron-vite build:

```ts
// electron.vite.config.ts
import { defineDesktopConfig } from '@nuxtbuilder/electron/vite'

export default defineDesktopConfig()
```

`appRoot` (the Nuxt app whose `.nuxt/desktop/` it reads) defaults to `projectRoot`, which defaults
to the current directory: pass it only when the Nuxt app lives elsewhere.

Run electron-vite from the app package: its `package.json` `dependencies` drive externalization
(override with `projectRoot`).

- Main and preload build this package's own sources (`mainEntry`, `preloadEntry`), so the app config
  stays one call. They are always emitted as CommonJS `.cjs` files, whatever the app package's
  `"type"`: the sandboxed preload cannot be an ES module. Override `build.lib.entry` through the
  `main` and `preload` options to build your own.
- The factory is TypeScript source (`src/vite/index.mts`). electron-vite does not bundle it into the
  config, so Node loads it directly: use Node 22.18 or newer (native type stripping).
- `#desktop/main-contributions` and `#desktop/app-config` (main), `#desktop/channels` (preload) and
  `#desktop/shell` (both) resolve to the generated `main-contributions.mjs`, `app-config.mjs`,
  `channels.mjs` and `shell.mjs`. The build fails with a hint to run `nuxt prepare` when any of them
  is missing, as after upgrading an app prepared by an older version. `shell.mjs` is data only:
  `assistantPanel` (the plugin that fills the panel, or `null`), `pages` (the nav items, as
  `{ label, path }`), `settingsSections` (the Settings section ids) and `plugins` (every plugin's id).
- The main build gets the app's own app ID, read from the top-level `appId` of the project's
  `electron-builder.yml` (pass the `appId` option to override it). The host registers it with the OS
  at startup (Windows app user model id: login-item naming, notifications, taskbar grouping). The
  build fails when no app ID can be found.
- `@nuxtbuilder/*` packages in the project's `dependencies` (and anything in the `bundle` option)
  are bundled into `out/main` instead of left as a runtime `require`: they are TypeScript source.
  Plugin entries and the npm packages they import are bundled too.
- The generated manifest lists each plugin as `{ id, channels, load }`, where `load` is a lazy
  `import()` of its main module. The bundler keeps each module as a chunk next to `index.cjs`, so
  plugin code is not evaluated while the main bundle loads.
- At startup the main process loads each plugin's module and calls its `register(ctx)`
  before the window loads. `handle(channel, handler)` accepts only channels that plugin declared, one
  handler per channel, and runs the trusted-sender guard before every call (same check as the appearance channels).
  Handlers reach `ipcMain` only after the plugin's `register` has finished, so a plugin that fails
  registers nothing.
- If a plugin's module throws while loading, its `register` throws or rejects, or loading plus
  `register` takes longer than 10 s, the app fails fast: it shows a startup error naming the plugin,
  closes the server and exits with code 1.
- `registerPluginContributions` resolves with the registered plugins, which `startMain` drives:
  right after registration it runs every start hook (manifest order, 10 s per plugin; a failure
  shows the same startup error, stops the plugins that started, closes the server and exits with
  code 1), it runs the resume hooks on `powerMonitor` `resume`, the clock-change hooks when the
  wall clock or the time zone changes, and the stop hooks in the before-quit shutdown.
- Electron has no event for a clock change, so once the plugins started the host compares the
  wall clock with a monotonic clock every 10 s (`watchClockChanges` in `src/main/clock-watch.ts`):
  a jump of more than 2 s either way, or a different time zone name or offset, runs every plugin's
  `onClockChange` hooks; normal time passing does not. A wake from sleep can count as a jump too,
  which only means one more re-plan. The watching stops before the stop hooks run.
- The preload exposes `window.desktop.invoke(channel, ...args)`. The allowlist is inlined into the
  preload bundle at build time (it may only `require('electron')`); a channel outside it rejects.
  The renderer types `channel` as the app's generated `DesktopChannel`.

### App config for the host

An app declares how the host runs it in the `desktop` section of its `nuxt.config`. Every field is
optional, and an app that declares none of them behaves as before (one main window at start):

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: ['@nuxtbuilder/core'],
  desktop: {
    backgroundMode: true, // tray app: no window at start, keeps running with no window
    tray: { icon: 'build/trayTemplate.png', tooltip: 'My app' }, // icon relative to the app root
    openAtLogin: { default: true }, // applied on first run only
    protocol: 'my-app', // deep links: my-app://<page path>, my-app://settings[/<section>]
    updates: { github: 'acme/notes' } // update notice: the repo's latest published release
  }
})
```

The section is typed (`DesktopAppConfig` from `@nuxtbuilder/kit`), written to
`.nuxt/desktop/app-config.mjs` by `@nuxtbuilder/core` and handed to `startMain` as `desktop`.

### Update notice

With `desktop.updates.github`, the packaged app tells the user of a newer release. It installs
nothing, so it works with an ad-hoc signed app.
- `createUpdateChecker` (`src/main/update-check.ts`) asks GitHub for the repository's latest
  published release (`/repos/<owner>/<name>/releases/latest`, without a token). Drafts and
  pre-releases are never "latest". It asks 10 seconds after the start, then every 6 hours.
- A newer version than `app.getVersion()` shows an **Update to <version>** pill in the navbar
  (`AppUpdatePill`). The pill opens the release page in the system browser.
- The host builds that page's address itself from the repository and the tag. The tag must be a
  plain version, and the page only asks to open "the update" (`desktop:open-update`).
- A failed check (offline, rate limit) is logged and leaves the pill as it was. The next check
  tries again.
- The repository must be public: GitHub answers 404 to a private one without a token, and the
  checker takes that as "no release yet".
- There are no checks in dev: `app.getVersion()` is Electron's own version there.

`checkUpdatesConfig` (`@nuxtbuilder/kit/shared`) refuses anything but `owner/name`, when the app
builds and again when it starts. The page reads the state with `window.desktop.getUpdate()` and
follows it with `onUpdate`.

### Deep links

With `desktop.protocol`, the system opens the app's links with it (the base packaging config adds
the scheme to electron-builder's `protocols`). A link brings up the main window, creating it for a
tray app, and only shows something the user could open by hand:

| Link | Opens |
| --- | --- |
| `my-app://` | the home page |
| `my-app://<page path>`, such as `my-app://ai-chat` | that page of the app, in the shell |
| `my-app://settings`, `my-app://settings/<section>` | Settings, at that section (or its first one) |

Any web page or app can make the user open a link, so a link carries nothing else.
- `parseDeepLink` (`src/main/deep-link.ts`) checks the raw text before any URL parsing could
  resolve `..`.
- The path must be plain segments (letters, digits, `-`, `_`): a dot, a `%`, a backslash, an empty
  segment, a user, a port, or anything over 2048 characters refuses the whole link.
- The query and the fragment are dropped.
- The preload (`onOpenLink`) checks each link's shape again.
- The page opens it only when it names a static page of the shell (`shellPagePath`). A route with
  params (`/chat/:id`, a catch-all) would let a link choose the record the page opens, so it shows
  nothing, as do an alert page and an unknown page. An unknown Settings section opens Settings at
  its first section.
- A launch with several links opens the window once, at the last one. On Windows the scheme is
  registered with `--` before the link, so a link cannot pass a switch to Chromium.

Links arrive in three ways:
- macOS sends `open-url`, also before the app is ready when a link launched it. `index.ts` keeps
  those until startup listens.
- Windows and Linux pass the link in the launch arguments: `process.argv` for the first launch,
  `second-instance` for a running copy.
- The scheme is registered with the system in a packaged app only. In dev it would register the
  bare Electron binary, so dev tests a link with a second launch instead:
  `electron . 'my-app://settings'` in the app folder.

`checkProtocolScheme` (`@nuxtbuilder/kit/shared`) refuses a scheme that is not a valid one, or one
the system or the web owns, such as `https`. It runs when the app builds (`@nuxtbuilder/core`) and
again when it starts, where a bad scheme only turns deep links off.

### Background mode and tray

Every app runs once: `startMain` takes Electron's single-instance lock before anything else. A
second launch quits at once, and the running copy gets `second-instance` and shows (or creates)
its main window. Two copies would each start a server and the plugins over the same stored data.

With `desktop.backgroundMode`, `startMain` runs the app as a tray app:

- On macOS it hides the Dock icon (`app.dock.hide()`) and shows it only while the main window is
  open (`app.dock.show()` when Open or a second launch brings the window up, then `app.focus`),
  so the window is a regular one in Cmd+Tab. Closing the main window hides the icon again; the
  app keeps running in the tray until Quit (tray) or Cmd+Q.
- After IPC registration succeeds, it registers the single tray: the icon from `desktop.tray.icon`
  (resolved against the app path, which is the app package in dev and the asar once packaged; the
  base packaging config packs it and its `@*x` variants), the tooltip from `desktop.tray.tooltip` (default: the
  app name), and a menu with Open (show or create the main window) and Quit (`app.quit()`, so the
  usual before-quit shutdown runs). On macOS a declared icon is a template image: name it
  `<name>Template.png` and add a `@2x` variant. Without a declared icon it uses the framework icon.
- A left click opens the tray menu, unless `desktop.tray.leftClick` is `'toggle-window'`: then a
  left click opens the main window (or brings it to the front), or closes it when it has focus,
  and a right click opens the menu. On Linux every click opens the menu, since Linux trays often
  report no clicks. Checked on macOS only: on Windows a tray click may take focus from the window
  first, so a second click may bring the window forward instead of closing it.
- With `leftClick: 'popover'` a left click opens `desktop.tray.popover`, a small window under the
  icon showing the app page `popover.route` (360 × 480 by default), and a right click opens the
  menu. A click while it shows hides it, and so does a click anywhere else. It keeps its page
  between uses. It opens above an icon in a taskbar at the bottom, and stays on the display. On
  macOS it has the system's popover material behind a page with a transparent background, and
  showing it activates the app, so the page gets the keyboard. Activating also brings an open main
  window in front of other apps' windows. When a click on the icon hides it and the app has no
  other window (minimized ones count), the app hides, so the app used before it gets the keyboard
  back; the next window the app opens shows it again. The desktop
  module checks the `tray` section when the app builds (`checkTrayConfig`).
  `src/main/popover-window.ts` holds it. Checked on macOS only. A click on the icon while the
  popover shows first takes its focus, which hides it; for 300 ms after that a click does not
  open it again. On Windows the click may arrive before the focus change, so this may differ there.
- It creates no main window at start, and closing every window does not quit the app.

Without background mode nothing changes: one main window at start, and closing every window quits
the app except on macOS. `startMain` owns both rules (`window-all-closed` is registered there). The
menu is built by `buildTrayMenu` (`src/main/tray-menu.ts`): host items first, then one group per
plugin that set items through its context's `tray`, in manifest order. The menu is rebuilt
whenever a plugin sets or clears its items.

A plugin's `tray.setTitle(text)` shows text beside the icon in the macOS menu bar, such as a
countdown. The bar shows every plugin's title in manifest order, joined with ` · `, with digits
of one width. A title change sets only the title: the menu is not rebuilt. Other systems show no
title.

### App icon badge

Each plugin sets its own count with its context's `badge`. `startMain` shows the total of every
registered plugin's count on the app icon (`app.setBadgeCount`, through `StartupDeps.setBadgeCount`)
whenever one changes. 0 takes the count off. macOS shows it on the Dock icon and Linux in a launcher
that supports counts. Windows shows none.

### Open at login

`startMain` receives the app's login item (`createLoginItem` in `src/main/login-item.ts`):

| OS      | How it registers                                                                 |
| ------- | -------------------------------------------------------------------------------- |
| macOS   | Electron's login-item API (`app.setLoginItemSettings`)                           |
| Windows | Electron's login-item API, with the entry named after the app ID                 |
| Linux   | An XDG autostart entry, `$XDG_CONFIG_HOME/autostart/<appId>.desktop` (else `~/.config/autostart`); it starts the AppImage when there is one |

The state is reported as `enabled`, `disabled`, `requires-approval` (macOS 13+, waiting for the
user in System Settings → General → Login Items) or `unsupported` (any other OS). On Windows an
entry the user turned off in Task Manager reads as `disabled`; on Linux, so does an entry marked
`Hidden=true` or `X-GNOME-Autostart-enabled=false`.

- **Started at login.** On Windows and Linux the entry starts the app with `--opened-at-login`;
  macOS reports it directly (`wasOpenedAtLogin`). Started at login, `startMain` creates no main
  window; the app opens one when it is activated.
- **First-run default.** `desktop.openAtLogin.default: true` is applied once, after IPC is
  registered and before the window. `login-item.json` in `userData` records that it was applied, so
  later starts never overwrite the user's choice. If applying it fails, it is retried on the next
  start.
- **Dev.** Nothing is registered in development: the login item reports `unsupported`, so the
  switch in Settings → General is hidden, and the first-run default is skipped.

The renderer reaches it through two built-in channels, both behind the trusted-sender check:

| Channel                     | Preload method                    | Result                              |
| --------------------------- | --------------------------------- | ----------------------------------- |
| `desktop:get-open-at-login` | `window.desktop.getOpenAtLogin()` | the state                           |
| `desktop:set-open-at-login` | `window.desktop.setOpenAtLogin(enabled)` | the state after the change; a non-boolean value rejects |

`window.desktop` is typed twice, in `src/preload/desktop.d.ts` and in
`packages/core/app/types/desktop.d.ts`; change both together with the preload.

### Sign-in, secrets and storage for plugins

`registerPluginContributions` hands every plugin three host capabilities, built in `index.ts`:

- **`signIn`**: `createSystemBrowserSignIn` (`src/main/system-browser-sign-in.ts`), given the
  browser opener (`shell.openExternal`), `fetch` and the app name. Each call starts a one-shot
  HTTP listener on `127.0.0.1:0`, opens the provider's authorization URL with PKCE (`S256`) and a
  random `state`, and on `/callback` checks `state` (a mismatch is rejected without exchanging the
  code), exchanges the code at the token endpoint from the main process (so the page CSP does not
  apply), answers the tab and closes the listener. Other paths get a 404; later redirects are
  ignored. After `SIGN_IN_TIMEOUT_MS` (5 minutes) the flow rejects with `code: 'timeout'`, aborts a
  running token request and closes every socket. An aborted `signal` option rejects with
  `code: 'cancelled'` and closes the same way. Failures are `SignInError`s with a `code`.
- **`secrets`**: `createSecretStore` (`src/main/secret-store.ts`) over `safeStorage`, in
  `<userData>/secrets/<plugin id>.bin` (one encrypted JSON document per plugin, written through a
  temporary file and a rename with mode `0o600`; writes per plugin are serialized). `forPlugin(id)` binds the
  plugin's namespace. When `safeStorage.isEncryptionAvailable()` is false, or on Linux when the
  backend is `basic_text` or `unknown`, writing is refused; nothing is stored in plaintext.
- **`storage`**: `createPluginStorage` (`src/main/plugin-storage.ts`), plain JSON for state that
  is not secret, in `<userData>/plugin-storage/<plugin id>.json` (one document per plugin, written
  through a temporary file and a rename with mode `0o600`; calls per plugin are serialized). `forPlugin(id)` binds
  the plugin's namespace. A file that is not valid JSON makes calls reject, naming the plugin.

All three are tested with fakes: a fake browser that follows the redirect against the real
loopback listener and a fake token endpoint, a fake `safeStorage` over an in-memory file system,
and an in-memory file system for the storage.

### Development seed

`devSeedFor` (`src/main/dev-seed.ts`) reads `NUXTBUILDER_DEV_SEED`, a comma-separated list of
plugin ids, once at startup, and `registerPluginContributions` hands each plugin `devSeed: true`
when its id is listed (see the [kit README](../kit/README.md#development-seed)). A packaged app
(`app.isPackaged`) ignores the variable, so no plugin is seeded there.

### Plugin push channel

`createPluginPush` (`src/main/plugin-push.ts`) delivers a plugin's `ctx.push`;
`registerPluginContributions` refuses a push on a channel the plugin did not declare before it gets
there. On each push it looks up every window (`BrowserWindow.getAllWindows()`, alert windows
included) and calls `webContents.send(channel, data)` only on those whose current URL is on the
Nuxt origin and whose path is one of the plugin's pages (`/<id>` and below, `isPluginPagePath`).
A destroyed window or a page on any other origin or path gets nothing. The one exception is the
plugin that fills the assistant panel (`#desktop/shell`'s `assistantPanel`): the main window gets its
pushes on any page of the Nuxt origin, since the panel is beside every page (kit ADR 0008). The
app's own main code (`desktop.main`, id `app`) is the other: its pushes go to every window whose
page is on the Nuxt origin and is none of `#desktop/shell`'s `plugins`' pages, in any case (kit ADR
0013). With an older `shell.mjs` that has no `plugins`, they reach `/app` pages only.

The preload exposes `window.desktop.onPush(channel, listener)` (`createOnPush`,
`src/preload/push.ts`), receive-only. It throws for a channel outside the generated allowlist and
for a channel of a plugin other than the one whose page is shown (`location.pathname`) or the one
that fills the assistant panel (and, on a page that is no plugin's, for the app's `plugin:app:*`
channels), drops a push that arrives once the window shows another plugin's page (the panel
plugin's pushes are not dropped), hands the listener the data only
(never the IPC event) and returns an unsubscribe function that removes its IPC listener.

### Alert windows

`createAlertWindows` (`src/main/alert-window.ts`) owns the plugins' alert windows, one per plugin
id; `registerPluginContributions` hands each plugin `alerts` bound to its id, and `openExternal`
(`shell.openExternal`, `http:` and `https:` only).

- **Options** (`buildAlertWindowOptions`): 420 × 360 by default (`ALERT_WINDOW_SIZE`), centered on the work area of the display
  under the cursor (`screen.getDisplayNearestPoint(screen.getCursorScreenPoint())`), frameless,
  not resizable, minimizable or full-screenable, skipped in the taskbar, created hidden with the
  appearance's background color and the same sandboxed preload as the main window. On macOS it is
  a `panel` (non-activating, so it can float over full-screen apps).
- **Fullscreen** (`open(route, data, { fullscreen: true })`): the window takes the display's whole
  `bounds` instead (the macOS menu bar included: `enableLargerThanScreen` lets a frameless window
  go over it), is not movable, has no shadow or rounded corners and a fully transparent background
  (`#00000000`), so the page paints a translucent overlay over the desktop. macOS adds
  `transparent`, `vibrancy: 'fullscreen-ui'` (the full-screen UI material, which follows light or
  dark) and `visualEffectState: 'active'` (the app is usually inactive while an alert shows, and
  the blur would otherwise turn flat gray); Windows uses `backgroundMaterial: 'acrylic'` without
  `transparent` (a composited transparent window gets no system backdrop; acrylic needs Windows 11
  22H2 or later); Linux has no native blur, only `transparent`. It is still `fullscreenable: false`:
  a window sized to the display, not native fullscreen, which would open a Space of its own.
- After creation: `setAlwaysOnTop(true, 'screen-saver')` and `setVisibleOnAllWorkspaces(true,
  { visibleOnFullScreen: true, skipTransformProcessType: true })` (the last keeps a background
  app's Dock icon hidden), then `showInactive()` on `ready-to-show`, so it never takes focus.
- `open(route, data, options?)` accepts only a path on the Nuxt origin (`/…`; `//host` and absolute URLs are
  refused) inside the plugin's own pages (`/<id>` and below, checked after `..` segments resolve), so a
  plugin cannot open another plugin's page. `options` (`resolveAlertLayout`) is fullscreen or a
  size: `resolveAlertSize` takes the default for each dimension left out, rounds the others and
  keeps them within `ALERT_WINDOW_BOUNDS` (280–960 × 160–800); a dimension that is not a finite
  number, a `fullscreen` that is not a boolean and a width or height given with `fullscreen: true`
  throw, naming the plugin. It applies when the window is created; a reused window keeps its mode
  and size. `open` creates the window or reuses the open one (loading the route again only if it
  changed), and sends `data` on `desktop:alert-data`; the preload exposes it as
  `window.desktop.onAlertData`, receive-only. The host keeps the latest data of each open alert
  and sends it again whenever the alert's page finishes loading (`did-finish-load`), so the data
  of the `open` that created the window, or that changed its route, reaches the new page. The
  preload listens from the start and hands the last data to a listener that subscribes later.
  `update` sends to the open alert only; `close` closes it, and the next `open` creates a new
  window.
- The window gets the same guards as the main window (`attachWindowGuards`). It is left out of the
  windows whose title bar overlay follows the appearance, and out of the count `activate` checks,
  so clicking the Dock icon still opens the main window while only an alert is open.

Tested with a fake window factory (`alert-window.test.ts`); the context binding is tested in
`plugin-contributions.test.ts`.

### Notifications

`createNotifications` (`src/main/notifications.ts`) shows the OS notifications plugins ask for with
`ctx.notify({ title, body?, onClick? })` (Electron's `Notification`), behind the host-owned
"Desktop notifications" switch in Settings → Notifications.

- **The switch** is saved in `<userData>/notifications.json` (`{ "version": 1, "enabled": … }`,
  written through a temporary file and a rename) and is on when nothing, or nothing readable, was
  saved.
- **`notify`** checks the notification (`checkDesktopNotification` from `@nuxtbuilder/kit/main`: a
  non-empty `title`, a string `body`, a function `onClick`) and throws, naming the plugin, for one it
  refuses. It returns `false`, showing nothing, while the switch is off or when
  `Notification.isSupported()` is `false`, and `true` once shown. A click runs the plugin's
  `onClick` in the main process; a failure is logged with the plugin id. Each shown notification
  stays referenced until it is clicked or closed, so its click handler is not garbage collected.

The renderer reaches the switch through two built-in channels, both behind the trusted-sender check:

| Channel                             | Preload method                                     | Result                                          |
| ----------------------------------- | -------------------------------------------------- | ----------------------------------------------- |
| `desktop:get-notifications-enabled` | `window.desktop.getNotificationsEnabled()`         | whether the switch is on                        |
| `desktop:set-notifications-enabled` | `window.desktop.setNotificationsEnabled(enabled)`  | the saved value; a non-boolean value rejects    |

Tested in `notifications.test.ts`; the context binding in `plugin-contributions.test.ts`.

### Shutdown

The main process keeps the server handle. On `before-quit` it defers the quit, runs the plugins'
stop hooks and, side by side, calls `close()` (stops accepting connections, closes open ones, runs
Nitro `close` hooks), all bounded by one 5s timeout, then quits. A hung stop hook therefore cannot
keep the server from closing or hold the quit past the timeout. `SIGINT`/`SIGTERM` call `app.quit()` and follow the same path. The preset
installs no process-wide handlers (no signal traps, no `uncaughtException` swallowing).

The embedded server entry (`resolveNuxtEntry`) is `$NUXT_OUTPUT_DIR/server/index.mjs` when
`NUXT_OUTPUT_DIR` is set, else `resources/nuxt/server/index.mjs` when packaged, else
`<app>/.output/server/index.mjs` (Electron's app path is the app package). The main process treats
any unpackaged run as development (`is.dev` is `!app.isPackaged`), including `pnpm start`
(`electron-vite preview`) in the app package: it then loads `NUXT_DEV_URL` and never starts the
embedded server, so the last fallback is not reached by the standard entry points.

The Nuxt client can use the sandbox-safe `window.desktop` API through `useDesktop()`.

### Appearance settings

Settings › Appearance (theme and color mode) is stored by the main process in
`appearance.json` under Electron's `userData` directory:

| OS      | Path                                                          |
| ------- | ------------------------------------------------------------- |
| Linux   | `~/.config/nxdesktop-app/appearance.json`                     |
| macOS   | `~/Library/Application Support/nxdesktop-app/appearance.json` |
| Windows | `%APPDATA%\nxdesktop-app\appearance.json`                     |

```json
{ "version": 1, "colorMode": "dark", "theme": "parchment" }
```

- `theme` is one of the 12 Nuxt UI theme presets (`default`, `mono`, `cobalt`, `sky`, `mint`, `iris`,
  `crimson`, `coral`, `sunset`, `carbon`, `bubblegum`, `parchment`); `colorMode` is `system`, `light`
  or `dark`. The presets live in `packages/core/app/utils/theme`; their fonts and icon sets are
  bundled at build time, so nothing is fetched at runtime.
- The file is created on the first change; until then the defaults apply (`system`, `default`).
- It is read before the window is created, so the window and title bar start in the stored theme's
  background color.
- A file saved before themes existed (`primary` and `neutral` instead of `theme`) loads as the
  Default theme and keeps its color mode.
- A missing, unreadable or invalid file falls back to the defaults; unknown values are replaced
  field by field. Deleting the file resets the appearance.
- Writes go to `appearance.json.tmp` and are then renamed, so a failed write keeps the old file.
- The renderer reads and writes it only through the guarded `desktop:get-appearance` and
  `desktop:set-appearance` IPC channels; invalid payloads are rejected without writing.
- In a plain browser (`nuxt dev` without Electron) the same settings are kept in `localStorage`
  under `nuxt-desktop:appearance`.

### Application menu

`startMain` installs the application menu (`buildApplicationMenu`, `src/main/app-menu.ts`):

- macOS: the app menu (About, Settings…, Services, Hide, Hide Others, Show All, Quit), then File,
  Edit, View and Window. Windows and Linux: File (Settings…, Quit), Edit, View, Window.
- Settings… (`CmdOrCtrl+,`) shows the main window, creating it for a tray app, and sends it
  `open-settings` on `desktop:menu-action`. The page receives it through the receive-only
  `window.desktop.onMenuAction`; a command that arrives while the window is still loading waits
  for the first listener. `@nuxtbuilder/core` opens the Settings modal on it.
- Edit and Window are Electron's role menus, which also give text fields their copy, paste and
  undo shortcuts on macOS. View has full screen, plus reload and the developer tools in dev.
- No zoom: the native window buttons do not follow the page zoom, so the title bar would no
  longer line up with them.

### Window size and position

The main window reopens where the user left it: `window-state.json` in the same `userData`
directory holds its last normal bounds and whether it was maximized
(`src/main/window-state.ts`).

```json
{ "version": 1, "bounds": { "x": 80, "y": 60, "width": 1280, "height": 820 }, "maximized": false }
```

- It is written 500 ms after the window stops moving or resizing, and at once when it closes
  (synchronously, so a quit cannot cut the write short). Writes go through a `.tmp` file and a rename.
- A minimized window is never saved: macOS and Windows report bogus bounds for it.
- Saved bounds are used only when the window's title bar can be grabbed: enough of its top strip
  (100×20 px) lies on a connected display's work area. A window may span two displays or sit a few
  pixels past an edge (Windows snapped windows). Otherwise, such as after unplugging a monitor, the
  window opens at the default 1200×800, centered. A maximized window is maximized again right before its first show.
- A missing or invalid file means the default size. Deleting it resets the window.

Tests: `pnpm test` (vitest) in this package.

### Release

Releases are built locally; there are no auto-updates, and CI does not package or publish. Run these in the app package
(`apps/quickstart`; the root `pnpm build:unpack` forwards there). Output goes to the app's `dist/`.

1. Bump `version` in the app's `package.json` (it names the artifact).
2. Build on the target operating system:

| Target  | Command            | Output                                          | Where it builds               |
| ------- | ------------------ | ----------------------------------------------- | ----------------------------- |
| Linux   | `pnpm build:linux` | `dist/nxdesktop-app-<version>.AppImage`         | Linux (verified)              |
| Windows | `pnpm build:win`   | `dist/nxdesktop-app-<version>-setup.exe` (NSIS) | Windows (not yet verified)    |
| macOS   | `pnpm build:mac`   | `dist/nxdesktop-app-<version>.dmg`              | macOS only (not yet verified) |

`pnpm build:unpack` produces an unpacked app for quick local runs (in `dist/linux-unpacked/` when built on Linux; `dist/win-unpacked/` on Windows, `dist/mac*/` on macOS).

Builds are unsigned. On Linux the AppImage runs directly
(`./dist/nxdesktop-app-<version>.AppImage`). If it refuses to start because Chromium's sandbox
helper is not configured, fix the host (enable unprivileged user namespaces, or install the
setuid `chrome-sandbox` helper) rather than shipping around it. `--no-sandbox` disables the
renderer sandbox for the whole app: use it only for local testing.
