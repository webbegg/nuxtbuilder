# Nuxt Starter Template

[![Nuxt UI](https://img.shields.io/badge/Made%20with-Nuxt%20UI-00DC82?logo=nuxt&labelColor=020420)](https://ui.nuxt.com)

Use this template to get started with [Nuxt UI](https://ui.nuxt.com) quickly.

- [Live demo](https://starter-template.nuxt.dev/)
- [Documentation](https://ui.nuxt.com/docs/getting-started/installation/nuxt)

<a href="https://starter-template.nuxt.dev/" target="_blank">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://ui.nuxt.com/assets/templates/nuxt/starter-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="https://ui.nuxt.com/assets/templates/nuxt/starter-light.png">
    <img alt="Nuxt Starter Template" src="https://ui.nuxt.com/assets/templates/nuxt/starter-light.png" width="830" height="466">
  </picture>
</a>

> The starter template for Vue is on https://github.com/nuxt-ui-templates/starter-vue.

## Quick Start

```bash [Terminal]
npm create nuxt@latest -- -t ui
```

## Deploy your own

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-name=starter&repository-url=https%3A%2F%2Fgithub.com%2Fnuxt-ui-templates%2Fstarter&demo-image=https%3A%2F%2Fui.nuxt.com%2Fassets%2Ftemplates%2Fnuxt%2Fstarter-dark.png&demo-url=https%3A%2F%2Fstarter-template.nuxt.dev%2F&demo-title=Nuxt%20Starter%20Template&demo-description=A%20minimal%20template%20to%20get%20started%20with%20Nuxt%20UI.)

## Setup

Make sure to install the dependencies:

```bash
pnpm install
```

## Development Server

This package is the reference NuxtBuilder desktop app: it owns the Electron config
(`electron.vite.config.ts`, `electron-builder.yml`, `build/` icons) next to the Nuxt app. Run the
scripts from here, or from the workspace root (`pnpm dev`, `pnpm build:unpack`).

Start Nuxt (`http://localhost:3000`) and Electron together:

```bash
pnpm dev
```

`pnpm dev` runs `dev:nuxt` (`nuxt dev`) and `dev:electron` (`electron-vite dev`) in parallel; the
Electron main process waits for the dev server. Each can also be started on its own. Closing the
Electron window does not stop `nuxt dev`; stop everything with Ctrl-C.

## Framework layer

The app shell, appearance settings, window chrome, SPA mode and the Electron Nitro preset come from
the `@nuxtbuilder/core` layer (`extends` in `nuxt.config.ts`); their tests run in `packages/core`.
This app only adds its own content (`app/pages/index.vue`, `app/components/AppLogo.vue`, head
metadata). A same-named file here overrides the layer's.

## Production

Build the application for production:

```bash
pnpm build
```

This is a plain Nuxt build, without the `start()` entry the Electron main process needs. To build
the desktop app, use the `build:*` scripts below.

Locally preview production build:

```bash
pnpm preview
```

### Desktop build

`pnpm build:nuxt` (the `nuxtbuilder-build-nuxt` bin of `@nuxtbuilder/electron`) runs `nuxt build` here
with `NUXT_DESKTOP=1`, so Nitro uses the `electron` preset in `packages/core/presets/electron`: same
output as `node-server`, but `.output/server/index.mjs` exports `start({ host, port })` ->
`{ url, close() }` instead of listening on import, and installs no signal or `uncaughtException`
handlers. The Electron main process owns the server lifecycle.

| Script                                                | What it does                                                             |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| `pnpm build:unpack`                                   | Nuxt build, electron-vite build, then an unpacked app in `dist/`         |
| `pnpm build:linux` / `build:win` / `build:mac`        | The same, packaged for that OS (build on that OS)                        |
| `pnpm start`                                          | Runs the electron-vite build against `.output` (after `build:nuxt`)      |

`electron-builder.yml` packs only `out/` (the electron-vite output) into the asar and ships `.output`
as `resources/nuxt`. Keep the Electron-only tooling (`electron`, `electron-builder`, `electron-vite`,
`@nuxtbuilder/*`, `nuxt`) in `devDependencies`: electron-builder copies `dependencies` into the asar.
Main and preload are emitted as `out/main/index.cjs` and `out/preload/index.cjs` (CommonJS, as the
sandboxed preload requires), so the app package can stay `"type": "module"`. See
`packages/electron/README.md` for the release steps.

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

## Renovate integration

Install [Renovate GitHub app](https://github.com/apps/renovate/installations/select_target) on your repository and you are good to go.
