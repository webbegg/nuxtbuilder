# Indaface

The Indaface desktop app: a Nuxt app that extends the `@nuxtbuilder/core` layer and owns its
Electron config. It started as a copy of [`apps/quickstart`](../quickstart/README.md), without the
hello example plugin.

| File | Role |
| --- | --- |
| `nuxt.config.ts` | `extends: ['@nuxtbuilder/core']`; feature plugins go in `modules`; the `desktop` section turns open at login on by default |
| `app/pages/index.vue`, `app/components/AppLogo.vue` | The app's own content; a same-named file overrides the layer's |
| `electron.vite.config.ts` | One call to `defineDesktopConfig({ appRoot })` from `@nuxtbuilder/electron/vite` |
| `electron-builder.yml`, `build/` | Packaging config (`appId: com.indaface.app`) and icons |
| `package.json` | Scripts and `main: ./out/main/index.cjs`; all dependencies are `devDependencies` |

Indaface runs as a background (tray) app: `desktop` in `nuxt.config.ts` declares background
mode and the tray (`build/trayTemplate.png` plus its `@2x`, a macOS template image, and the tooltip
"Indaface"). It starts with only the tray icon and no Dock icon; the tray's Open shows the main
window. electron-builder ships the tray icon through `files`.

Features belong in plugins, not in `app/`: a plugin carries its pages, components, API routes and
Electron IPC handlers as one unit. Adding one takes a `devDependency` and a `modules` entry; see
[Writing a plugin](../../docs/writing-a-plugin.md). Indaface adds
[`google-calendar`](../../plugins/google-calendar/README.md), its meeting alerts.

## Development

```bash
pnpm install                  # from the workspace root
pnpm --filter indaface dev    # nuxt dev + electron-vite dev; Ctrl-C stops both
GOOGLE_CALENDAR_DEV_SEED=1 pnpm --filter indaface dev   # also seeds two due meetings: an alert opens
```

An agent can run and drive it with the shared run skill driver; see
[`.claude/skills/run-indaface`](.claude/skills/run-indaface/SKILL.md).

## Desktop build

```bash
pnpm --filter indaface build:unpack   # unpacked app in apps/indaface/dist/
pnpm --filter indaface build:mac      # or build:win / build:linux, on that OS
```

How the build and the embedded Nitro server work is described in the
[quickstart README](../quickstart/README.md#desktop-build).

## Before shipping

- `author` in `package.json` and `maintainer` in `electron-builder.yml` are still template values.
- The icons in `build/` and `public/favicon.ico` are the template's.
- Code signing and notarization are not configured (`notarize: false`).
- The workspace CI lints and typechecks this app, but its build step only builds the quickstart.
