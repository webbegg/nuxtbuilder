# nxdesktop-app

An Electron application with Vue and TypeScript

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode) + [Volar](https://marketplace.visualstudio.com/items?itemName=Vue.volar)

## Project Setup

### Install

```bash
$ pnpm install
```

### Development

The window shows the Nuxt app (`../nuxt-app`). Run both processes:

```bash
# terminal 1
$ cd ../nuxt-app && pnpm dev
# terminal 2
$ pnpm dev
```

The main process loads `NUXT_DEV_URL` (default `http://localhost:3000`).

### Build

`build:*` scripts first run `build:nuxt` (`scripts/build-nuxt.mjs`), which builds `../nuxt-app`
with `NUXT_DESKTOP=1` so Nitro uses the `electron` preset (`nuxt-app/presets/electron`). The
resulting `nuxt-app/.output` is packaged as `resources/nuxt` (`extraResources`). That preset's
`server/index.mjs` does not listen on import; it exports `start({ host, port })`. At startup the
main process dynamically imports it and calls `start()` on `127.0.0.1` with an OS-assigned port;
the window loads the returned URL. A plain `pnpm build` in `nuxt-app` lacks `start()` and is
rejected with a clear startup error.

### Shutdown

The main process keeps the server handle. On `before-quit` it defers the quit, calls `close()`
(stops accepting connections, closes open ones, runs Nitro `close` hooks) bounded by a 5s
timeout, then quits. `SIGINT`/`SIGTERM` call `app.quit()` and follow the same path. The preset
installs no process-wide handlers (no signal traps, no `uncaughtException` swallowing).

When not packaged and not in dev (e.g. `pnpm start`), the entry is read from
`../nuxt-app/.output`, or from `$NUXT_OUTPUT_DIR` if set.

The Nuxt client can use the sandbox-safe `window.desktop` API through `useDesktop()`.
The original Vue renderer in `src/renderer` is kept but no longer loaded.

Tests: `pnpm test` (vitest).

```bash
# For windows
$ pnpm build:win

# For macOS
$ pnpm build:mac

# For Linux
$ pnpm build:linux
```
