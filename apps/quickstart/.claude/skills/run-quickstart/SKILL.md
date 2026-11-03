---
name: run-quickstart
description: Build, run, and drive the NuxtBuilder quickstart Electron + Nuxt desktop app. Use when asked to run or start the app, take a screenshot of its UI, click through it, call a plugin IPC channel or Nitro route in the running app, check the renderer console, or confirm a change works in the real desktop app (not just tests).
---

The quickstart is the reference desktop app: `nuxt dev` serves the UI on
`http://localhost:3000` and Electron opens a window that loads it. Agents drive it with
`.claude/skills/run-quickstart/driver.mjs`. `up` starts both processes in the background
with Chrome DevTools Protocol (CDP) enabled. Every other command connects to the running
window, does one thing, and exits: no REPL, no tmux, no Playwright, only Node built-ins.

All paths are relative to `apps/quickstart/`. Verified on macOS (x64, Node 26.11.1,
pnpm 12.9.1). Not run on Linux: CI builds on Ubuntu but never launches the app.

## Prerequisites

Node.js 22.18 or newer (the driver uses the global `fetch` and `WebSocket`) and the pnpm
version pinned in the root `package.json` (`packageManager`).

## Setup

```bash
pnpm install          # from the repo root; also runs `nuxt prepare` per package
```

Nothing to build: `up` runs the dev servers.

## Run (agent path)

```bash
cd apps/quickstart
node .claude/skills/run-quickstart/driver.mjs up       # ~25s; repairs Electron if needed
node .claude/skills/run-quickstart/driver.mjs status
node .claude/skills/run-quickstart/driver.mjs ss 01-home
node .claude/skills/run-quickstart/driver.mjs click-text Settings
node .claude/skills/run-quickstart/driver.mjs click-text Light
node .claude/skills/run-quickstart/driver.mjs eval 'document.documentElement.className'   # "light"
node .claude/skills/run-quickstart/driver.mjs click-text System                           # restore
node .claude/skills/run-quickstart/driver.mjs goto /hello
node .claude/skills/run-quickstart/driver.mjs invoke plugin:hello:greet '"Agent"'
node .claude/skills/run-quickstart/driver.mjs console 4000
node .claude/skills/run-quickstart/driver.mjs down
```

`up` prints `electron: window ready, CDP on 127.0.0.1:9333` once the Vue app is mounted
in the window. Then **read the screenshot**. It is the renderer's own output, so it doesn't
depend on window focus or macOS screen-recording permission.

Screenshots go to `$TMPDIR/quickstart-shots/` (override: `SCREENSHOT_DIR`). Logs and pid
state go to `$TMPDIR/quickstart-run/` (`nuxt.log`, `electron.log`). Every command prints
absolute paths.

Renderer commands drive the first window on the Nuxt origin. With several windows open (such
as a plugin's alert window next to the main window), pick one by path: `PAGE=/google-calendar/alert`
drives the first window whose path starts with that value.

| command | what it does |
|---|---|
| `up` | repair the Electron binary if missing, start `nuxt dev`, wait for HTTP 200, start `electron-vite dev --remoteDebuggingPort 9333`, wait until `#__nuxt` is mounted (or, for a background app, until the host logs `[tray] registered`) |
| `down` | SIGTERM, then SIGKILL, each process group; leaves no Electron behind |
| `status` | process groups, dev server, renderer page title and URL |
| `ensure-electron` | only the Electron binary repair |
| `windows` | list the open renderer windows (`0 window(s)` for a background app in the tray) |
| `open` | launch the app a second time (`pnpm exec electron .`): a background app's running copy opens its main window and the second copy exits |
| `ss [name]` | renderer screenshot |
| `url` | current renderer URL |
| `goto <path>` | client-side navigation through the Nuxt router (`/`, `/settings/appearance`, `/hello`) |
| `text [css]` | `innerText` of the selector (default `body`) |
| `click <css>` / `click-text <text>` | DOM click; `click-text` matches `a, button, label, [role]`, exact text first, then contains |
| `eval <js>` | evaluate in the renderer, promises awaited, prints JSON (e.g. `window.desktop.ping()` gives `"pong"`) |
| `invoke <channel> [json-arg...]` | `window.desktop.invoke(...)`: goes through the preload allowlist and the main-process trusted-sender guard, like plugin code does |
| `console [ms]` | reload the page and print console messages and exceptions for `ms` (default 5000) |
| `logs [nuxt\|electron] [lines]` | tail a process log |

The plugin layer (what most PRs touch) is reachable here: `invoke` covers a plugin's
`ipcMain` handler and `curl http://localhost:3000/api/_hello/greeting` covers its Nitro
route. An undeclared channel fails in the preload with
`ERROR: Error: Channel not allowed: plugin:nope`.

## Other apps and background (tray) apps

The driver drives any app of the workspace: set `APP_DIR` to the app's directory (default: this
skill's app). Logs and screenshots then go to `$TMPDIR/<app>-run/` and `$TMPDIR/<app>-shots/`.
Indaface has its own skill that wraps this ([run-indaface](../../../../indaface/.claude/skills/run-indaface/SKILL.md)).

An app with `desktop.backgroundMode` starts with no window. `up` then waits for the host's
`[tray] registered` log line and prints `electron: running in the tray, 0 window(s)`. Every
renderer command needs a window: run `open` first (a second launch, which the single-instance
lock turns into "open the main window"). Closing that window (`eval 'window.close()'`) leaves the
app running in the tray.

To run next to another `pnpm dev` (another worktree), move all three ports:
`NUXT_PORT=3012 NUXT_DEV_URL=http://localhost:3012 CDP_PORT=9342 node .../driver.mjs up`, and pass
the same `NUXT_DEV_URL` and `CDP_PORT` to every later command.

## Run (human path)

```bash
pnpm dev     # from the repo root: nuxt dev + electron-vite dev in parallel; Ctrl-C stops both
```

## Test

```bash
pnpm test    # from the repo root
```

Last run: kit 59, core 124, electron 261, plugin-hello 15 tests, all passing. `pnpm lint` in
`apps/quickstart` also lints this skill's `driver.mjs`. Keep it clean
(`pnpm exec eslint --fix .claude/skills/run-quickstart/driver.mjs`).

## Gotchas

- **Electron binary silently missing on Node 26.** Electron's `install.js` finds its cached
  zip, then exits 0 without unpacking `Electron.app` or writing `path.txt`. The extract-zip
  step does not finish under Node 26.11. Re-running the installer does the same.
  `up`/`ensure-electron` falls back to `ditto -x -k <cached zip> node_modules/electron/dist`
  and writes `path.txt` itself. The macOS cache is `~/Library/Caches/electron/<hash>/`.
  Every `pnpm install` that changes the workspace re-runs Electron's postinstall and removes the
  binary again, so run `ensure-electron` after installing.
- **Electron ignores SIGTERM.** pnpm and electron-vite exit, and Electron stays running
  with no parent. Killing a tmux session running `pnpm dev` therefore leaves Electron windows
  behind. `down` waits on the whole process group and SIGKILLs what's left. Strays:
  `pgrep -fl Electron.app/Contents/MacOS/Electron`.
- **Appearance settings persist** in `~/Library/Application Support/nxdesktop-app/appearance.json`
  (dev and human runs share it). A screenshot can come up in another theme or accent color
  than you expect. Restore anything you change (e.g. `click-text System`).
- **Desktop screenshots of the window are unreliable.** `screencapture` showed the window
  as an empty dark frame twice while the DOM had the full UI. The cause was not found. Use
  `ss`, which captures the renderer through CDP.
- **Start order matters for the human path.** `pnpm dev` starts both at once. The window
  appeared before Nuxt had finished its first build. `up` starts Nuxt first and waits.
- **Harmless noise:** `ERROR:ui/gl/egl_util.cc:92 ... eglQueryDeviceAttribEXT: Bad attribute`
  in `electron.log`, and the dev-only "Electron Security Warning (Insecure
  Content-Security-Policy)" in the console. The CSP is applied only in packaged builds.

## Troubleshooting

- **`Error: Electron uninstall`** from electron-vite: the binary is missing (first gotcha).
  Run `node .claude/skills/run-quickstart/driver.mjs ensure-electron`.
- **`ERROR: http://localhost:3000 is already served by another process`**: a `pnpm dev`
  is already running. Stop it (and any stray Electron), then `up`.
- **zsh: `no such file or directory: node .claude/...`**: you put the command in a variable
  (`$DR ss`). zsh does not word-split variables. Use a function:
  `dr() { node .claude/skills/run-quickstart/driver.mjs "$@"; }`.
