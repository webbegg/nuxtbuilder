# @nuxtbuilder/plugin-tasks

An example plugin: a task list that the user and the app's assistant both work on. It shows the
whole path of kit ADR 0009 in one small plugin.

| Part | Where |
| --- | --- |
| Tasks, the channels, and the store in the plugin's `storage` | `src/tasks.ts` |
| The channels the pages call, and the actions the assistant runs, on the same store | `src/main.ts` |
| The task list of a page, kept current by the `changed` push | `src/runtime/composables/useTasks.ts` |
| The open tasks, with a view context and a `New task` command (⌘⇧N) | `src/runtime/pages/tasks.vue` (`/tasks`) |
| The done tasks | `src/runtime/pages/done.vue` (`/tasks/done`) |
| Wiring: pages, nav items, channels | `src/module.ts` |

## Actions

| Action | Read-only | What it does |
| --- | --- | --- |
| `tasks__list` | yes | The open tasks, or the done ones, or all |
| `tasks__add` | no | Adds a task `{ title, notes? }` |
| `tasks__complete` | no | Marks a task done, or open again with `done: false` |
| `tasks__remove` | no | Removes a task |

The assistant (ai-chat) runs `list` without asking. It shows an approval card before the
others. Every change, from a page or from an action, pushes the whole list on
`plugin:tasks:changed`, so an open task page shows it at once.

Each page describes its tasks, with their ids, to the assistant through core's `useViewContext`.
That lets the assistant answer "what's left?" without a tool call.

[apps/agentic-app](../../apps/agentic-app/README.md) puts it together with ai-chat.
