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
- **Command palette** (both shells): ⌘K / Ctrl+K opens `AppCommandPalette` with the registered
  commands (`useCommands`), "Go to" (Home and every nav item), the Settings sections (the plugins'
  own pages too, `ctx.addSettingsPage`), and the color modes (saved like Settings › Appearance).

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

### `useConfirm()`

Asks the user to confirm, in a dialog every window renders once (`<AppConfirmDialog>`, with or
without the shell). It returns a function that resolves `true` when the user confirms and `false`
when they dismiss it: Cancel, Escape or a click outside. A question asked while another is shown
waits its turn.

```ts
const confirm = useConfirm()
if (await confirm({
  title: 'Delete the plan?',
  description: 'Its tasks go with it.',
  confirmLabel: 'Delete', // default "Confirm"
  cancelLabel: 'Keep it', // default "Cancel"
  color: 'error', // default "primary"
  icon: 'i-lucide-trash-2'
})) await remove()
```

Enter answers the focused button: Confirm for a plain question, Cancel when `color` is `error`,
so a destructive action never happens by accident.

### `useNotify()`

Toasts that look the same everywhere, through Nuxt UI's `useToast()`:

| Call | Toast |
| --- | --- |
| `error(title, cause?)` | What failed and why. The why drops the `Error invoking remote method '…': Error:` wrapper of an error from the main process, and a Copy error action copies `title: why`. |
| `success(title, description?)` | A check mark. |
| `info(title, description?)` | An info icon. |

### `useDelayedLoading(loading, options?)`

Whether to show a loading state for `loading` (a ref or a getter), without flicker: only once the
load has run for `delay` (150 ms), and then for at least `minimum` (400 ms). A quick load shows
nothing at all. Pair it with Nuxt UI's `USkeleton` or `UEmpty`:

```vue
<script setup lang="ts">
const showSkeleton = useDelayedLoading(() => plans.value === undefined)
</script>

<template>
  <USkeleton v-if="showSkeleton" class="h-4 w-40" />
</template>
```

### `useViewContext()` and `useAssistantPanel()`

When a plugin adds the app's assistant panel (`ctx.addAssistantPanel`), the shell shows it on the
right of every page. The navbar's toggle and ⌘J show and hide it.

- **A page says what it shows.** The view lives as long as the component that defined it, and the
  last one defined wins. Leave secrets out of `describe`, because its text goes to the
  assistant's provider:

  ```ts
  useViewContext().define({
    title: 'Weekly plan',
    describe: () => plan.value.tasks.map(task => \`- \${task.title}\`).join('\\n')
  })
  ```

- **The panel reads it when it asks.**
  - `snapshot()` returns `{ app?, path, title?, details? }`: the app is the document title, and
    `details` is `describe()`'s text, cut at 8000 characters.
  - `text()` returns the same as instructions.
  - `title` is the view's title, kept up to date without calling `describe`, so the panel can say
    what it shares.
- **`useAssistantPanel()`** has `available`, `label`, `icon`, `isOpen`, and `open()`, `close()` and
  `toggle()`, so a page can offer "Ask about this".

### `useCommands()`

The app's commands. Each one shows in the ⌘K palette under "Commands", latest first, with its
keys. With a `shortcut` it also runs on that key anywhere in the window. A shortcut does not run
while the user types in a field, unless the command sets `whileTyping`.

```ts
// In a page: the command lives as long as the page shows.
useCommands().register({
  id: 'notes.new',
  label: 'New note',
  icon: 'i-lucide-plus',
  shortcut: 'meta_n', // ⌘N on macOS, Ctrl+N elsewhere
  run: () => createNote()
})
```

- The assistant panel's assistant can list the main window's commands and, once the user
  approves, run one (kit ADR 0010). Set `assistant: false` to keep a command from it, as the
  panel's own Show or hide does.
- `register` returns the function that removes the command. In a component's setup the command
  is removed with the component. In a Nuxt plugin it lasts as long as the app.
- Registering an id again replaces the earlier command.
- A shortcut runs the command registered last with it, so a page can take over a key while it shows.
- Shortcuts use Nuxt UI's format: modifiers (`meta`, `ctrl`, `alt`, `shift`) then one key, joined
  by `_`.
- These throw:
  - a missing id, label or `run`;
  - a malformed shortcut;
  - a shortcut without `meta`, `ctrl` or `alt`, unless its key is a function key (that would be typing);
  - a shortcut the app already uses: ⌘K, ⌘, and the menu's ⌘Q, ⌘W, ⌘H, ⌘M, ⌘R, ⌘Z, ⌘X, ⌘C,
    ⌘V, ⌘A. Off macOS the same keys with Ctrl are refused, plus Ctrl+Y, Ctrl+Shift+I, F11 and Alt+F4.
- A command that fails is logged, so a key press never throws.
- The icon name must appear literally in the app's or plugin's files, because the client icon
  bundle is built from a scan.
