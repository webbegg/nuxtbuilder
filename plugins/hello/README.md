# @nuxtbuilder/plugin-hello

The example plugin to copy when you write your own. It contributes one of everything,
all through `defineDesktopPlugin` from `@nuxtbuilder/kit`:

| Contribution | Where | How |
| --- | --- | --- |
| Page `/hello` | `src/runtime/pages/hello.vue` | `extendPages` (plain `nuxt/kit`) |
| Component `<HelloGreeting>` | `src/runtime/components/Greeting.vue` | `ctx.addComponentsDir` adds the `Hello` prefix |
| Composable `useHello()` | `src/runtime/composables/useHello.ts` | `addImportsDir` (plain `nuxt/kit`) |
| Route `GET /api/_hello/greeting` | `src/runtime/server/greeting.get.ts` | `ctx.addServerRoute` enforces the `/api/_hello/` prefix |
| IPC handler `plugin:hello:greet` | `src/main.ts` | `main: { entry, channels }` + `defineDesktopMain` |
| Section in Settings → General | `src/runtime/settings/GeneralSection.vue` | `ctx.addGeneralSettingsSection` |

`src/module.ts` wires it together. The page shows the API result and the IPC result;
the IPC call goes through `window.desktop.invoke` and falls back to a message when the
page runs in a plain browser.

## Using it

An app needs a dependency and a `modules` entry (see `apps/quickstart`):

```json
{ "devDependencies": { "@nuxtbuilder/plugin-hello": "workspace:*" } }
```

```ts
export default defineNuxtConfig({ modules: ['@nuxtbuilder/plugin-hello'] })
```

## Notes

- Tailwind scans this plugin's folder automatically (`meta.url` in `src/module.ts`), so
  `ml-2` in `Greeting.vue`, used nowhere else, is still generated.
- Run `pnpm test` here for the module and main-process tests; `src/runtime` is
  type-checked by the app that installs the plugin (`pnpm typecheck` in `apps/quickstart`).
