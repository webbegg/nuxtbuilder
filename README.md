# NuxtBuilder

A plugin-based framework for building Nuxt + Electron desktop apps.

[![CI](https://github.com/webbegg/nuxtbuilder/actions/workflows/ci.yml/badge.svg)](https://github.com/webbegg/nuxtbuilder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Nuxt 4](https://img.shields.io/badge/Nuxt-4-00DC82?logo=nuxt.js&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-desktop-47848F?logo=electron&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)

![The hello plugin page in the quickstart app](apps/quickstart/screenshots/hello-plugin.png)

## Why

Everything is a plugin. An app is composed at build time from a core framework and feature plugins,
and one plugin contributes pages, components, composables, Nitro API routes and Electron
main-process IPC handlers as a single unit: add it to `modules` and all of its parts come with it.
A plugin is a Nuxt module, added through `@nuxtbuilder/kit`.

## Features

- **One plugin, every layer**: pages, components, composables, Nitro routes and Electron IPC handlers
  declared in one place, under a namespace derived from the plugin's id.
- **Embedded server**: the Electron main process starts the Nitro server on `127.0.0.1`; the Nuxt app
  runs as a SPA (`ssr: false`).
- **Guarded IPC**: the sandboxed preload only allows the channels that plugins declare, and handlers
  run behind a trusted-sender check.
- **Host capabilities for plugins**: system-browser OAuth sign-in (PKCE), an encrypted secret store
  per plugin backed by the OS keychain, plain JSON storage per plugin, and frameless alert windows.
- **App shell**: appearance settings, window chrome, settings sections that plugins add, tray and
  background mode, open at login.
- **Assistant actions**: plugins can expose actions that the assistant (ai-chat) runs, with approval
  for the ones that change things.
- **Shared tooling**: an electron-vite config factory, a packaging base config for electron-builder,
  and a run driver (`nuxtbuilder-run`) that agents use to start and drive an app.

## Quick start

Prerequisites: Node.js 22.18 or newer (CI runs Node 24) and the pnpm version pinned in
`packageManager` in [package.json](package.json).

```bash
git clone https://github.com/webbegg/nuxtbuilder.git
cd nuxtbuilder
pnpm install
pnpm dev
```

`pnpm dev` starts `nuxt dev` and `electron-vite dev` together for the quickstart app and opens its
window (Ctrl-C stops both).

## Write a plugin

A plugin is a Nuxt module built with `defineDesktopPlugin`. This is [`plugins/hello`](plugins/hello),
trimmed to its essentials:

```ts
// plugins/hello/src/module.ts
import { addImportsDir } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'

export default defineDesktopPlugin({
  meta: { id: 'hello', url: import.meta.url },
  // The Electron main-process half; `channels` is the allowlist for the preload.
  main: { entry: './main.ts', channels: ['plugin:hello:greet', 'plugin:hello:greeted'] },
  setup(_options, _nuxt, ctx) {
    ctx.addComponentsDir('./runtime/components') // <HelloGreeting>
    ctx.addServerRoute(`${ctx.apiPrefix}greeting`, './runtime/server/greeting.get.ts', { method: 'get' })
    ctx.addPage('', './runtime/pages/hello.vue') // /hello
    addImportsDir(ctx.resolve('./runtime/composables'))
  }
})
```

```ts
// plugins/hello/src/main.ts: runs in the Electron main process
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

An app then lists the plugin in `modules`: `export default defineNuxtConfig({ modules: ['@nuxtbuilder/plugin-hello'] })`.
The full guide is [docs/writing-a-plugin.md](docs/writing-a-plugin.md).

## Packages

This repository is a pnpm workspace. The packages are consumed from source (`workspace:*`); nothing
is published yet.

| Package | What it is |
| --- | --- |
| [`@nuxtbuilder/kit`](packages/kit/README.md) | The plugin authoring API (`defineDesktopPlugin`, `defineDesktopMain`) |
| [`@nuxtbuilder/core`](packages/core/README.md) | A Nuxt layer with the app shell, appearance settings, window chrome, `useDesktop()` and the Electron Nitro preset. It sets `ssr: false` (SPA), and its framework module collects plugin contributions and generates the manifest the Electron build imports |
| [`@nuxtbuilder/electron`](packages/electron/README.md) | The Electron main process (embedded Nitro server on `127.0.0.1`), the sandboxed preload, the `defineDesktopConfig` electron-vite config factory and the `nuxtbuilder-build-nuxt` bin |

## Plugins

| Plugin | What it does |
| --- | --- |
| [hello](plugins/hello/README.md) | The example to copy: a page, a component, a composable, an API route, an IPC handler and a settings section |
| [tasks](plugins/tasks/README.md) | A task list the user and the assistant both work on, through actions |
| [ai-chat](plugins/ai-chat/README.md) | A Claude agent chat on the user's own API key (or Claude Code login): history, linked folders, access modes |
| [assistant](plugins/assistant/README.md) | A day assistant: a briefing of the calendar and the unread GitHub and Jira items, and a plan for the free time |
| [composio](plugins/composio/README.md) | Third-party apps through Composio, with the user's own key, and their tools for the assistant |
| [github](plugins/github/README.md) | Your open GitHub pull requests, from the `gh` CLI: reviews requested from you and your own |
| [google-calendar](plugins/google-calendar/README.md) | Meeting alerts: Google sign-in, Calendar sync, an always-on-top alert window and an agenda card |
| [jira](plugins/jira/README.md) | The open Jira tickets assigned to you: API token in Settings, Atlassian CLI as a fallback |
| [planner](plugins/planner/README.md) | Plans Jira tickets and GitHub pull requests on the free time of the day |

## Apps

| App | What it is |
| --- | --- |
| [quickstart](apps/quickstart/README.md) | The reference app: extends core, uses the hello and ai-chat plugins and owns its Electron config. Copy it to start an app |
| [agentic-app](apps/agentic-app/README.md) | The assistant runs the app's actions: ai-chat with the tasks and composio plugins |
| [indaface](apps/indaface/README.md) | A personal day-dashboard desktop app built on the framework (calendar, Jira, GitHub, planner, assistant). macOS releases are built by [release-mac.yml](.github/workflows/release-mac.yml) |

## Apps showcase

The screenshot at the top is the hello plugin's page in the quickstart app: a Nitro route, an Electron IPC call and an Electron push, all from one plugin. Each app below has more screenshots (dark mode) in its README.

| [quickstart](apps/quickstart/README.md) | [agentic-app](apps/agentic-app/README.md) | [indaface](apps/indaface/README.md) |
| :---: | :---: | :---: |
| <a href="apps/quickstart/README.md"><img src="apps/quickstart/screenshots/settings.png" alt="quickstart: the Settings modal" width="280"></a> | <a href="apps/agentic-app/README.md"><img src="apps/agentic-app/screenshots/approval.png" alt="agentic-app: the assistant asking approval to add a task" width="280"></a> | <a href="apps/indaface/README.md"><img src="apps/indaface/screenshots/home.png" alt="indaface: Home on first run" width="280"></a> |
| The reference app: hello plugin, Claude chat, Settings | The assistant runs the app's actions, with approval | A personal day dashboard (calendar, Jira, GitHub), shown on first run |

## Layout

```
apps/              quickstart, agentic-app, indaface
packages/kit/      plugin authoring API
packages/core/     Nuxt layer + plugin contribution collector
packages/electron/ main process, preload, electron-vite factory and the shared packaging base
                   (src/builder/base-config.ts) each app's electron-builder.yml extends
plugins/           feature plugins (see above)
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

Requires Node.js 22.18 or newer (CI runs Node 24) and the pnpm version pinned in `packageManager`.
Run from the repository root:

| Command | What it does |
| --- | --- |
| `pnpm install` | Installs the workspace and runs `nuxt prepare` for each Nuxt package |
| `pnpm dev` | Starts `nuxt dev` and `electron-vite dev` together for the quickstart (Ctrl-C stops both) |
| `pnpm dev:nuxt` / `pnpm dev:electron` | Starts one of the two on its own |
| `pnpm build:unpack` | Builds the quickstart and produces an unpacked desktop app in `apps/quickstart/dist/` |
| `pnpm test` | Runs every package's tests (`pnpm -r test`) |
| `pnpm typecheck` | Type-checks every package |
| `pnpm lint` | Lints every package |

## Testing

`pnpm test` runs each package's Vitest suite (`pnpm -r test`); `@nuxtbuilder/kit/testing` has the
helpers plugin tests use. `.github/workflows/ci.yml` runs on pushes to `main` and on pull requests,
on Ubuntu with Node 24: a frozen-lockfile install, then `pnpm lint`, `pnpm typecheck`,
`pnpm test`, and the quickstart's `build:nuxt` and `build:electron`. It does not package the app
or run on Windows or macOS.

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

## License

[MIT](LICENSE) © 2026 Marcos Juan. `apps/quickstart` and `apps/indaface` derive from a Nuxt UI
template and also carry its MIT notice in their own `LICENSE` files.
