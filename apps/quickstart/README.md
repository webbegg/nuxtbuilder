# Quickstart

The reference NuxtBuilder desktop app, with an example plugin and a Claude chat: copy it to start your own.

The reference NuxtBuilder desktop app: a Nuxt app that extends the `@nuxtbuilder/core` layer, uses
the `@nuxtbuilder/plugin-hello` and `@nuxtbuilder/plugin-ai-chat` plugins and owns its Electron config. Copy it to start an app.

## Screenshots

Dark mode, from the app running in development.

![The hello plugin page: a Nitro route, an Electron IPC call and an Electron push](screenshots/hello-plugin.png)

The hello plugin's page: a Nitro API route, an Electron IPC call and an Electron push, all from one plugin.

![Settings, Appearance: color mode and theme](screenshots/settings.png)

The Settings modal from the core layer: Appearance switches color mode and theme, and plugins add their own sections.

![The Claude chat page, empty](screenshots/ai-chat.png)

The `/ai-chat` page from the ai-chat plugin: a Claude chat with no folder linked yet.

## What it shows

- **Home** (`app/pages/index.vue`) is the app's own page, with links to the hello page and the chat.
- **`/hello`** is the [hello plugin](../../plugins/hello/README.md): one plugin contributing a page, a
  component, a composable, an API route, an IPC handler and a settings section.
- **`/ai-chat`** and the assistant panel come from the [ai-chat plugin](../../plugins/ai-chat/README.md).
  Claude signs in with an Anthropic API key from Settings → Claude, or with your Claude Code login.
- **Settings, window chrome and appearance** come from the `@nuxtbuilder/core` layer.

## Run it

```bash
pnpm install   # from the workspace root
pnpm dev       # from the root, or from apps/quickstart
```

See [Development](#development) for what `pnpm dev` starts. An agent can run and drive the app with
the run driver; see [`.claude/skills/run-quickstart`](.claude/skills/run-quickstart/SKILL.md).

| File | Role |
| --- | --- |
| `nuxt.config.ts` | `extends: ['@nuxtbuilder/core']` and `modules: ['@nuxtbuilder/plugin-hello', '@nuxtbuilder/plugin-ai-chat']` |
| `app/pages/index.vue` | The app's own content; a same-named file overrides the layer's |
| `electron.vite.config.ts` | `defineDesktopConfig()` from `@nuxtbuilder/electron/vite` |
| `electron-builder.yml`, `build/` | The app's identity over the framework's base packaging config, and its icons |
| `eslint.config.mjs` | `withNuxt(...appLintConfig)`, with `appLintConfig` from `@nuxtbuilder/core/eslint` |
| `package.json` | Scripts that call the `nuxtbuilder` CLI, and `main: ./out/main/index.cjs`; all dependencies are `devDependencies` |

The app shell, appearance settings, window chrome, SPA mode (`ssr: false`) and the Electron Nitro
preset come from the core layer, and their tests run in `packages/core`. Adding a plugin takes a
dependency and a `modules` entry; see [Writing a plugin](../../docs/writing-a-plugin.md).

## Presets for a new app

A new app copies this folder and changes only what is its own. Each config file is thin because it
extends a framework preset:

| File | Preset | What the app keeps |
| --- | --- | --- |
| `nuxt.config.ts` | The `@nuxtbuilder/core` layer, which also sets the default ESLint stylistic options (`eslint.config.stylistic`) | Its plugins (`modules`), its `desktop` section, its title |
| `eslint.config.mjs` | `appLintConfig` from `@nuxtbuilder/core/eslint`: Tailwind class checks against core's stylesheet; `out` and `dist` ignored | Its own rules, as more arguments to `withNuxt` |
| `electron.vite.config.ts` | `defineDesktopConfig()` from `@nuxtbuilder/electron/vite`: main and preload from the framework, the app root read from the working directory | Options only to override (`appRoot`, `bundle`, `main`, `preload`) |
| `electron-builder.yml` | `extends: node_modules/@nuxtbuilder/electron/src/builder/base-config.ts`: the output folders, `out/` in the asar, the Nuxt output as `resources/nuxt`, the tray icon from `desktop.tray.icon` | `appId`, `productName`, `win.executableName`, `linux.executableName`; its icons go in `build/` |
| `package.json` scripts | The `nuxtbuilder` CLI of `@nuxtbuilder/electron`: one command per script (see [Scripts](#scripts)) | Nothing: each script is `nuxtbuilder <its name>` |
| `tsconfig.json` | The standard Nuxt file: it references the configs Nuxt generates in `.nuxt/` | Nothing (TypeScript does not inherit `references` through `extends`, so there is no shared base) |

The tray icon is packaged with its `@2x` variant: the core layer lists it in
`.nuxt/desktop/packaged-files.json` and the base packaging config adds it to `files`. Keep the icon
inside the app folder.

## Development

Run the scripts here, or from the workspace root (`pnpm dev`, `pnpm build:unpack`).

```bash
pnpm install   # from the workspace root; also runs `nuxt prepare` and writes .nuxt/desktop
pnpm dev
```

`pnpm dev` runs `nuxt prepare` and then `dev:nuxt` (`nuxt dev`, `http://localhost:3000`) and
`dev:electron` (`electron-vite dev`) in parallel, each output line prefixed with its script name.
`nuxt prepare` runs first because electron-vite bundles main once at startup, from what Nuxt writes
to `.nuxt/desktop`. The Electron main process waits for the dev server, and the
window loads `NUXT_DEV_URL` (default `http://localhost:3000`). Closing the Electron window does not
stop `nuxt dev`; stop everything with Ctrl-C.

## Scripts

Every script in `package.json` is a call to the `nuxtbuilder` CLI, a bin of `@nuxtbuilder/electron`
(`"build:mac": "nuxtbuilder build:mac"`). The CLI runs the app's own tools (`nuxt`,
`electron-vite`, `electron-builder`, `eslint`) in the app folder, so a new app copies the scripts
unchanged. `pnpm exec nuxtbuilder help` lists the commands:

| Command | What it runs |
| --- | --- |
| `dev` | `nuxt prepare`, then `dev:nuxt` and `dev:electron` side by side |
| `dev:nuxt` / `dev:electron` | `nuxt dev` / `electron-vite dev` |
| `start` | `electron-vite preview` |
| `build` / `preview` | plain `nuxt build` / `nuxt preview` |
| `build:nuxt` | `nuxt build` with `NUXT_DESKTOP=1` |
| `build:electron` | `electron-vite build` |
| `build:unpack` | `build:nuxt`, `build:electron`, `electron-builder --dir` |
| `build:win` / `build:mac` / `build:linux` | `build:nuxt`, `build:electron`, `electron-builder --win` / `--mac` / `--linux` |
| `postinstall` | `nuxt prepare`, `electron-builder install-app-deps` |
| `lint` / `typecheck` | `eslint .` / `nuxt typecheck` |

A command stops at the first tool that fails and exits with its code. Extra arguments go to the
last tool it runs (`pnpm build:mac --publish never` passes `--publish never` to electron-builder);
for `dev`, to both `nuxt dev` and `electron-vite dev`. In `dev`, a process that exits cleanly
leaves the other running (closing the window does not stop `nuxt dev`), a failing one stops both,
and Ctrl-C stops both.

## Desktop build

`pnpm build:nuxt` runs `nuxt build` here with `NUXT_DESKTOP=1`, so Nitro uses the `electron` preset from `packages/core/presets/electron`.
The output is the same as `node-server`, except that `.output/server/index.mjs` exports
`start({ host, port })` -> `{ url, close() }` instead of listening on import. The Electron main
process owns the server lifecycle.

| Script | What it does |
| --- | --- |
| `pnpm build:unpack` | `build:nuxt`, `build:electron`, then an unpacked app in `dist/` |
| `pnpm build:linux` / `build:win` / `build:mac` | The same, packaged for that OS (build on that OS) |
| `pnpm build:nuxt` / `pnpm build:electron` | Only the Nuxt build, or only the electron-vite build (`out/`) |
| `pnpm start` | `electron-vite preview`: see below |
| `pnpm build` / `pnpm preview` | Plain `nuxt build` / `nuxt preview`. No `start()` entry, so not for the desktop app |

The base packaging config packs only `out/` (the electron-vite output, plus the tray icon) into the
asar and ships `.output` as `resources/nuxt`. Keep the Electron-only tooling (`electron`, `electron-builder`, `electron-vite`,
`@nuxtbuilder/*`, `nuxt`) and plugins in `devDependencies`: electron-builder copies `dependencies`
into the asar, and main is bundled by electron-vite. Main and preload are emitted as
`out/main/index.cjs` and `out/preload/index.cjs` (CommonJS, as the sandboxed preload requires), so
the app package can stay `"type": "module"`. See `packages/electron/README.md` for the release steps.

### What `pnpm start` does

`start` is `electron-vite preview`. It rebuilds main and preload into `out/` (it runs the electron-vite
build first, unless you pass `--skipBuild`) and then launches the unpackaged Electron app. It does
not build Nuxt, and it does not run the app against `.output`: the main process treats an unpackaged
app as development (`is.dev` from `@electron-toolkit/utils` is `!app.isPackaged`), so it waits for a
Nuxt server at `NUXT_DEV_URL` (default `http://localhost:3000`) and fails after 30 s if none answers.
Use it to try the electron-vite build of main and preload against a running `pnpm dev:nuxt`. To run
the embedded server, use a packaged build (`pnpm build:unpack`, then run the executable in
`dist/linux-unpacked/` or the equivalent).

The packaged app finds the embedded server like this (`resolveNuxtEntry` in
`packages/electron/src/main/nuxt-server.ts`), and runs it on `127.0.0.1` with an OS-assigned port:

1. `$NUXT_OUTPUT_DIR/server/index.mjs`, when `NUXT_OUTPUT_DIR` is set (checked first, so it can
   point a non-dev run at another build output);
2. `resources/nuxt/server/index.mjs` when packaged;
3. otherwise `<appPath>/.output/server/index.mjs`, where `appPath` is the app package. Because
   an unpackaged run is always treated as development, the standard entry points do not reach this
   fallback.

## Continuous integration

The workspace CI lives at the repository root (`.github/workflows/ci.yml`) and lints, typechecks
and tests this app with the rest of the workspace, then runs `build:nuxt` and `build:electron`.
`renovate.json` in this folder comes from the original single-app repository; Renovate only reads
its configuration from the repository root, so it has no effect here.
