# @nuxtbuilder/electron

Electron desktop shell that runs the Nuxt app in `apps/quickstart` (workspace root: `../..`).

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
# at the workspace root
$ pnpm install
```

### Development

The window shows the Nuxt app (`apps/quickstart`). Run both processes from the workspace root:

```bash
# terminal 1
$ pnpm dev:nuxt
# terminal 2
$ pnpm dev:electron
```

The main process loads `NUXT_DEV_URL` (default `http://localhost:3000`).

### Build

`build:*` scripts first run `build:nuxt` (`scripts/build-nuxt.mjs`), which builds `apps/quickstart`
with `NUXT_DESKTOP=1` so Nitro uses the `electron` preset (`packages/core/presets/electron`). The
resulting `apps/quickstart/.output` is packaged as `resources/nuxt` (`extraResources`). That preset's
`server/index.mjs` does not listen on import; it exports `start({ host, port })`. At startup the
main process dynamically imports it and calls `start()` on `127.0.0.1` with an OS-assigned port;
the window loads the returned URL. A plain `pnpm build` in `apps/quickstart` lacks `start()` and is
rejected with a clear startup error.

### Plugin IPC and the electron-vite config

Plugins contribute main-process handlers through a manifest that `@nuxtbuilder/core` generates in
the Nuxt app (`<app>/.nuxt/desktop/`, written by `nuxt prepare`, `nuxt dev` and `nuxt build`).
`defineDesktopConfig` (`@nuxtbuilder/electron/vite`) wires it into the electron-vite build:

```ts
// electron.vite.config.ts
import { defineDesktopConfig } from '@nuxtbuilder/electron/vite'

export default defineDesktopConfig({ appRoot: '/path/to/the/nuxt/app' })
```

- The factory is TypeScript source (`src/vite/index.mts`). electron-vite does not bundle it into the
  config, so Node loads it directly: use Node 22.18 or newer (native type stripping).
- `#desktop/main-contributions` (main) and `#desktop/channels` (preload) resolve to the generated
  `main-contributions.mjs` and `channels.mjs`. The build fails with a hint to run `nuxt prepare`
  when the manifest is missing.
- `@nuxtbuilder/*` packages in the project's `dependencies` (and anything in the `bundle` option)
  are bundled into `out/main` instead of left as a runtime `require`: they are TypeScript source.
  Plugin entries and the npm packages they import are bundled too.
- At startup the main process calls each plugin's `register({ handle })` before the window loads.
  `handle(channel, handler)` accepts only channels that plugin declared and runs the
  trusted-sender guard before every call (same check as the appearance channels).
  If a `register` throws, the app fails fast: it shows a startup error naming the plugin and exits.
- The preload exposes `window.desktop.invoke(channel, ...args)`. The allowlist is inlined into the
  preload bundle at build time (it may only `require('electron')`); a channel outside it rejects.
  The renderer types `channel` as the app's generated `DesktopChannel`.

### Shutdown

The main process keeps the server handle. On `before-quit` it defers the quit, calls `close()`
(stops accepting connections, closes open ones, runs Nitro `close` hooks) bounded by a 5s
timeout, then quits. `SIGINT`/`SIGTERM` call `app.quit()` and follow the same path. The preset
installs no process-wide handlers (no signal traps, no `uncaughtException` swallowing).

When not packaged and not in dev (e.g. `pnpm start`), the entry is read from
`../../apps/quickstart/.output`, or from `$NUXT_OUTPUT_DIR` if set.

The Nuxt client can use the sandbox-safe `window.desktop` API through `useDesktop()`.

### Appearance settings

Settings › Appearance (theme, primary and neutral color) is stored by the main process in
`appearance.json` under Electron's `userData` directory:

| OS      | Path                                                          |
| ------- | ------------------------------------------------------------- |
| Linux   | `~/.config/nxdesktop-app/appearance.json`                     |
| macOS   | `~/Library/Application Support/nxdesktop-app/appearance.json` |
| Windows | `%APPDATA%\nxdesktop-app\appearance.json`                     |

```json
{ "version": 1, "colorMode": "dark", "primary": "violet", "neutral": "zinc" }
```

- The file is created on the first change; until then the defaults apply (`system`, `green`, `slate`).
- It is read before the window is created, so the window and title bar start in the stored theme.
- A missing, unreadable or invalid file falls back to the defaults; unknown values are replaced
  field by field. Deleting the file resets the appearance.
- Writes go to `appearance.json.tmp` and are then renamed, so a failed write keeps the old file.
- The renderer reads and writes it only through the guarded `desktop:get-appearance` and
  `desktop:set-appearance` IPC channels; invalid payloads are rejected without writing.
- In a plain browser (`nuxt dev` without Electron) the same settings are kept in `localStorage`
  under `nuxt-desktop:appearance`.

Tests: `pnpm test` (vitest).

### Release

Releases are built locally; there are no auto-updates and no CI.

1. Bump `version` in `package.json` (it names the artifact).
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
