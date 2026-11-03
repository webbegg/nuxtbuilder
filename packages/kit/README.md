# @nuxtbuilder/kit

Authoring API for NuxtBuilder desktop plugins. A plugin is a Nuxt module; this
package wraps `defineNuxtModule` with id validation, namespaces and a typed
Electron main-process contribution. Consumed from source (`workspace:*`), no build step.

## `defineDesktopPlugin` (`@nuxtbuilder/kit`)

```ts
import { defineDesktopPlugin } from '@nuxtbuilder/kit'

export default defineDesktopPlugin({
  meta: { id: 'my-notes', url: import.meta.url }, // name?, version?, configKey?
  defaults: { greeting: 'hi' },
  moduleDependencies: {},
  main: { entry: './main.ts', channels: ['plugin:my-notes:save'] },
  setup(options, nuxt, ctx) {
    ctx.addComponentsDir('./runtime/components') // prefix: MyNotes
    ctx.addServerRoute('/api/_my-notes/list', './runtime/server/list')
  }
})
```

- `id` must match `/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/`; errors are thrown at definition time.
- Module name defaults to `@nuxtbuilder/plugin-<id>`, `configKey` to the camelCase id.
- `ctx`: `id`, `channel(name)` (`plugin:<id>:<name>`), `apiPrefix` (`/api/_<id>/`),
  `componentPrefix` (PascalCase id), `resolve(...paths)` (needs `meta.url`),
  `addServerRoute` and `addComponentsDir` (enforce the namespaces; plain `nuxt/kit` calls still work),
  `addGeneralSettingsSection(component)` (a section in Settings → General).
- `main.channels` must be `plugin:<id>:<name>` (name `/^[a-z][a-zA-Z0-9-]*$/`), no duplicates.
  `main.entry` is absolute or relative to `meta.url`. The plugin pushes
  `{ id, entry, channels }` through the `desktop:main-contributions` hook, which the
  core framework module calls to collect contributions.
- With `meta.url`, the plugin's directory is also pushed through the `desktop:tailwind-sources`
  hook, so core scans it for Tailwind utility classes (`@source`). Without `meta.url`, nothing is scanned.
- `ctx.addGeneralSettingsSection(component)` pushes `{ id, component }` (the component path, absolute
  or relative to `meta.url`; an empty path throws) through the `desktop:general-settings-sections`
  hook. Core collects the sections into `#build/desktop/general-settings-sections` and Settings →
  General renders them below the built-in settings, in plugin order.

## `defineDesktopMain` (`@nuxtbuilder/kit/main`)

Nuxt-free, safe to bundle into the Electron main process.

```ts
import { defineDesktopMain } from '@nuxtbuilder/kit/main'

export default defineDesktopMain(({ handle }) => {
  handle('plugin:my-notes:save', (event, note) => { /* ... */ })
})
```

The host passes a `DesktopMainContext`; `handle` only accepts declared channels and
runs behind the trusted-sender check.
