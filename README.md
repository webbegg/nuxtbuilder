# NuxtBuilder

A plugin-based framework for Nuxt desktop apps. An app is composed at build time from a core
framework and feature plugins; **everything is a plugin**. A plugin is a Nuxt module, added through
`@nuxtbuilder/kit`, that can contribute pages, components, composables, Nitro API routes and
Electron main-process IPC handlers as one unit.

This repository is a pnpm workspace. The packages are consumed from source (`workspace:*`); nothing
is published yet.

- **`@nuxtbuilder/kit`**: the plugin authoring API (`defineDesktopPlugin`, `defineDesktopMain`).
- **`@nuxtbuilder/core`**: a Nuxt layer with the app shell, appearance settings, window chrome,
  `useDesktop()` and the Electron Nitro preset. It sets `ssr: false` (SPA), and its framework module
  collects plugin contributions and generates the manifest the Electron build imports.
- **`@nuxtbuilder/electron`**: the Electron main process (embedded Nitro server on `127.0.0.1`),
  the sandboxed preload, the `defineDesktopConfig` electron-vite config factory and the
  `nuxtbuilder-build-nuxt` bin.

## Layout

```
apps/quickstart/   reference app: extends core, uses the hello and ai-chat plugins, owns the Electron config
apps/agentic-app/  the assistant runs the app's actions (kit ADR 0009): ai-chat and the tasks plugin
packages/kit/      plugin authoring API
packages/core/     Nuxt layer + plugin contribution collector
packages/electron/ main process, preload, electron-vite factory and the shared packaging base
                   (src/builder/base-config.ts) each app's electron-builder.yml extends
plugins/hello/     example plugin: page, component, composable, API route, IPC handler
plugins/tasks/     example plugin: a task list the user and the assistant both work on, through actions
plugins/google-calendar/  meeting alerts for Indaface: Google sign-in, Calendar sync, an alert window and its page
plugins/ai-chat/   a Claude agent chat on the user's own API key: history, linked folders, access modes
plugins/jira/      the open Jira tickets assigned to you (Indaface Home): API token, Atlassian CLI fallback
docs/              guides
```

## Architecture

Build time:

1. A plugin module (built with `defineDesktopPlugin`) registers its pages, components and server
   routes with Nuxt and, if it has a main-process half, pushes `{ id, entry, channels, options }`
   through the `desktop:main-contributions` hook (`options` are the plugin's resolved options, which
   reach its main module as `ctx.options`).
2. The `@nuxtbuilder/core` module collects and validates the contributions (unique ids and channels)
   and writes `.nuxt/desktop/main-contributions.mjs`, `channels.mjs` and `channels.d.ts` in the app.
   It also writes `app-config.mjs`: the app's own `desktop` section of `nuxt.config` (background
   mode, tray icon and tooltip, open at login), which the host reads at startup.
   Settings sections that plugins add (`ctx.addSettingsSection`, `ctx.addGeneralSettingsSection`) go to
   `.nuxt/desktop/settings-sections.mjs`. `packaged-files.json` lists the files the host
   loads from the app's own folder at runtime (the tray icon and its `@Nx` variants), which the
   shared packaging base adds to the app's electron-builder `files`.
3. The app's `electron.vite.config.ts` (`defineDesktopConfig`) bundles those files into the Electron
   main process and the preload.

Runtime, inside Electron:

- The main process starts the embedded Nitro server on `127.0.0.1` and loads each plugin's main
  module. A plugin that fails to load or register stops the app with an error dialog naming it.
- Renderer to main: `window.desktop.invoke(channel, ...)` goes through the preload, which only
  allows the channels declared by plugins, to the plugin's `ipcMain` handler behind the
  trusted-sender check.
- Renderer to server: plain HTTP to the plugin's Nitro route under `/api/_<id>/`.
- An app that declares `desktop: { backgroundMode: true }` runs as a tray app: no window at
  start, no Dock icon on macOS, keeps running when its window closes, and a second launch opens
  the running copy's main window. The host owns the tray (Open, Quit). Apps without it keep one
  main window at start. See [packages/electron](packages/electron/README.md#background-mode-and-tray).
- The host's own settings use built-in channels rather than plugin channels, such as `desktop:get-open-at-login` and
  `desktop:set-open-at-login` behind the same trusted-sender check (see
  [packages/electron](packages/electron/README.md#open-at-login)).
- Plugins get host capabilities in the main process: a system-browser OAuth sign-in (PKCE and a
  one-shot `127.0.0.1` redirect; the token exchange runs in main) and an encrypted secret store
  per plugin backed by the OS keychain, plus a plain JSON storage per plugin for state that is not
  secret (see
  [packages/electron](packages/electron/README.md#sign-in-secrets-and-storage-for-plugins)).
- Plugins can open one alert window each: frameless, above full-screen apps, on every workspace,
  shown without taking focus, sized or covering the whole display over a blurred desktop. It loads a page of the app, so the same guards apply (see
  [packages/electron](packages/electron/README.md#alert-windows)).

The writing guide covers the plugin side in detail: [docs/writing-a-plugin.md](docs/writing-a-plugin.md).

## Commands

Requires Node.js 22.18 or newer and the pnpm version pinned in `packageManager`. Run from the
repository root:

| Command | What it does |
| --- | --- |
| `pnpm install` | Installs the workspace and runs `nuxt prepare` for each Nuxt package |
| `pnpm dev` | Starts `nuxt dev` and `electron-vite dev` together for the quickstart (Ctrl-C stops both) |
| `pnpm dev:nuxt` / `pnpm dev:electron` | Starts one of the two on its own |
| `pnpm build:unpack` | Builds the quickstart and produces an unpacked desktop app in `apps/quickstart/dist/` |
| `pnpm test` | Runs every package's tests (`pnpm -r test`) |
| `pnpm typecheck` | Type-checks every package |
| `pnpm lint` | Lints every package |

## Documentation

- [Writing a plugin](docs/writing-a-plugin.md)
- [apps/quickstart](apps/quickstart/README.md): the reference app, desktop builds
- [packages/kit](packages/kit/README.md): authoring API
- [packages/electron](packages/electron/README.md): main process, preload, config factory, releases
- [apps/agentic-app](apps/agentic-app/README.md): the assistant working in the app through its
  plugins' actions
- [plugins/hello](plugins/hello/README.md): the example plugin
- [plugins/tasks](plugins/tasks/README.md): the example of actions for the assistant
- [plugins/google-calendar](plugins/google-calendar/README.md): meeting alerts (Indaface)
- [plugins/ai-chat](plugins/ai-chat/README.md): a Claude chat with history, linked folders and
  access modes ([glossary](plugins/ai-chat/GLOSSARY.md))
- [plugins/jira](plugins/jira/README.md): the open Jira tickets assigned to you (Indaface)

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests, on Ubuntu with Node 24:
a frozen-lockfile install, then `pnpm lint`, `pnpm typecheck`, `pnpm test`, and the quickstart's
`build:nuxt` and `build:electron`. It does not package the app or run on Windows or macOS.
