# @nuxtbuilder/core

The Nuxt layer of NuxtBuilder: the app shell, appearance settings, window chrome and the
framework module that collects plugin contributions. See the [repository README](../../README.md)
for how an app extends it.

## Shell

Every page renders in the shell (`AppShell`), unless it sets `definePageMeta({ shell: false })`.

- **Navbar shell** (default): each page's `AppNavbar` holds Home and the Settings cog.
- **Sidebar shell** (opt-in): set it in the app's `app.config.ts`:

  ```ts
  export default defineAppConfig({ shell: { sidebar: true } })
  ```

  A sidebar holds the search, Home, the plugins' nav items (`ctx.addNavItem`, in plugin order) and
  Settings. It is resizable (double-click the handle to reset) and collapsible to an icon rail; its
  width and state persist in `localStorage` (`nuxtbuilder-shell-sidebar-main`). Below `lg` (1024px)
  it becomes a slideover opened by the navbar's toggle. On macOS the window buttons sit over the
  sidebar's header, so the navbar drops its 5rem start padding beside it, and the collapsed rail is
  5rem wide.
- **Command palette** (both shells): ⌘K / Ctrl+K opens `AppCommandPalette` with "Go to" (Home and
  every nav item), the Settings sections, and the color modes (saved like Settings › Appearance).

## Composables

The layer auto-imports these in every app and plugin page or component.

### `useAsyncAction()`

One action that takes time, for a Settings section or an alert page. It returns:

| Member | Meaning |
| --- | --- |
| `run(action)` | Runs `action` (a function returning a promise). A call while a run is under way is ignored, so a double click does not start the action twice. Never rejects. |
| `busy` | `true` while a run is under way (read-only). Bind it to the control's `loading` or `disabled`. |
| `error` | The message of the last failure (through `errorMessage` from `@nuxtbuilder/kit/shared`), cleared when the next run starts. Writable, so the page can show other failures in the same place. |

```vue
<script setup lang="ts">
const { run, busy, error } = useAsyncAction()
const dismiss = () => run(async () => useDesktop()?.invoke('plugin:my-plugin:dismiss'))
</script>

<template>
  <UButton label="Dismiss" :disabled="busy" @click="dismiss" />
  <p v-if="error" class="text-error">{{ error }}</p>
</template>
```

An action that must restart when pressed again, such as a sign-in that replaces the one under
way, does not go through `run`.
