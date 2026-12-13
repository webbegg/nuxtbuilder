# Agentic App

A desktop app where Claude works in the app with you: it reads and changes your tasks through the actions the plugins expose, and asks before it changes anything.

## Screenshots

Dark mode, from the app running in development.

![Home: the app's intro, the note and prompts to try](screenshots/home.png)

Home: what the app is, the note the assistant can read and write, and prompts to try.

![The assistant panel asking approval to add a task](screenshots/approval.png)

The prompt "Add a task to draft the Q3 roadmap" on `/tasks`: Claude calls `tasks__add` and shows an approval card with the input.

![The task added after approval](screenshots/task-added.png)

After Allow, the task appears on the page and Claude confirms.

## What it shows

A NuxtBuilder app where the assistant works with you: the assistant panel's plugin (ai-chat) runs
the actions every plugin adds (kit [ADR 0009](../../packages/kit/docs/adr/0009-assistant-actions.md)).
It is the place to develop and try that feature. It is built like [quickstart](../quickstart/README.md),
with these plugins:

| Plugin | What it brings |
| --- | --- |
| [ai-chat](../../plugins/ai-chat/README.md) | Claude in the assistant panel (⌘J) and on `/ai-chat`. It gets every plugin's actions as tools of a chat with no folder, and adds `open-page` and `open-settings` |
| [tasks](../../plugins/tasks/README.md) | A task list at `/tasks` and `/tasks/done`, with the actions `list` (read-only), `add`, `complete` and `remove` |
| [composio](../../plugins/composio/README.md) | Apps such as Linear or Notion through your own Composio key (Settings → Integrations), with the actions `search-tools` and `read` (read-only) and `run` (asks first) |

## Run it

```bash
pnpm install                 # from the repo root
cd apps/agentic-app
pnpm dev
```

Claude signs in with an Anthropic API key from Settings → Claude, or with your Claude Code login.

## Try it

Open the panel (⌘J) on any page and ask:

- "What's on my task list?" On `/tasks` Claude answers from the page's view context. Anywhere
  else it runs `tasks__list`, which needs no approval.
- "Add three tasks to prepare Friday's demo." Each `tasks__add` shows an approval card with its
  input. Once you allow one, `/tasks` shows the new task at once, through the `changed` push.
- "Show me the done tasks." Claude runs `ai-chat__open-page` with `/tasks/done`. The page opens as
  a deep link would.
- "Open Settings at the Claude section." This runs `ai-chat__open-settings`.
- With a Composio key and Linear connected in Settings → Integrations: "What are my open Linear
  issues?" Claude runs `composio__search-tools`, then `composio__read` for a tool on your
  read-only list, or `composio__run`, which shows an approval card with the tool and its input.

Deny a card, and Claude is told you denied it.

## How a capability reaches the assistant

1. The plugin's main module adds an action next to its channels with
   `ctx.addAction(defineAction({ name, description, input: z.object(...), readOnly?, run }))`.
   See `plugins/tasks/src/main.ts`.
2. The host collects every plugin's actions. It hands them to the plugin that fills the assistant
   panel only, as `ctx.assistant`.
3. ai-chat serves them on an SDK MCP server, `app`, for each turn of a chat with no folder. It
   allows read-only ones and asks before the rest (`plugins/ai-chat/src/app-tools.ts`).
4. The page shows changes through its own push, and tells the assistant what it shows with
   `useViewContext().define(...)`.

An app can also add actions without a plugin (kit
[ADR 0013](../../packages/kit/docs/adr/0013-app-main-code.md)). `desktop.main` in `nuxt.config.ts`
points at `desktop/main.ts`, which runs in the main process as `app`. It adds `app__read-note`
(read-only) and `app__write-note` (approved each time). Home shows the note through the
`plugin:app:*` channels in `desktop/channels.ts`, and a write pushes it there at once. Try "Write
my note: call Ana on Monday" from Home.
