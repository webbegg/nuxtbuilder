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

`build:*` scripts first run `build:nuxt` (`pnpm --dir ../nuxt-app build`). The resulting
`nuxt-app/.output` is packaged as `resources/nuxt` (`extraResources`). At startup the main
process picks a free port, sets `NITRO_HOST=127.0.0.1` / `NITRO_PORT`, and dynamically imports
`resources/nuxt/server/index.mjs`; the window loads that local URL.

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
