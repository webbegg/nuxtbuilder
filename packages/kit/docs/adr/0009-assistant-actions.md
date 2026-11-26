# 9. Plugins add actions, and the assistant panel's plugin runs them

Date: 2026-11-26. Status: accepted.

## Context

The assistant panel (ADRs 0007 and 0008) can read the page the user is on, but it cannot do
anything in the app. Asked to learn from BuilderIO's agent-native, where "the agent and the UI are
equal callers" of one `defineAction` per operation, the user chose to have the framework register
what apps and plugins can do, so the assistant can call it. In agent-native, an action is:

- a file with a description, a schema (Zod), `readOnly` and `needsApproval`, and `run`;
- collected into one registry, and turned into an agent tool unless it opts out;
- able to move the UI only through a `navigate` action, which writes a command the UI consumes.

Here the agent (the Claude Agent SDK) runs in the main process, inside ai-chat. A plugin's own
main code is also there, but plugins cannot reach each other's handlers.

## Decision

- A plugin's main module adds actions while it registers: `ctx.addAction(defineAction({ name,
  title?, description, input, readOnly?, run }))`.
  - `input` is a schema object with `shape` and `safeParse`, such as a Zod `z.object(...)`. The
    kit does not depend on Zod. `run` gets the parsed input, typed from the schema, and a
    `signal` that aborts when the caller stops waiting (the user stopped the reply).
  - `name` follows the channel name rule. The action's id is `<plugin id>__<name>`, at most 54
    characters, so it stays a valid tool name under an MCP server prefix (`mcp__app__`).
  - `readOnly: true` says the action changes nothing. Leaving it out means it changes something.
  - Each name is added once, and only while `register` runs. As with `handle`, a plugin whose
    registration fails leaves no action behind.
- The host keeps every plugin's actions in one registry, in plugin order.
- Only the plugin that fills the assistant panel gets `ctx.assistant`. Other plugins get
  `undefined`. It has:
  - `actions()`: every registered action's id, plugin, name, title, description, `readOnly` and
    input schema.
  - `runAction(id, input, { signal }?)`: checks the input against the schema, then runs the
    action with the signal.
  - `pages`: the app's nav items, as `{ label, path }`.
  - `settingsSections`: the ids of the Settings sections.
  - `open(link)`: shows a page, or Settings, in the main window as a deep link would (ADR 0003).
    The host checks the path with the deep link's rules, and the page applies the same rules as
    for a deep link.
- The host does not ask the user anything. The plugin that runs actions for an agent must ask the
  user before each one that is not `readOnly`. ai-chat does this with its approval card.
- Core adds the nav items and the Settings section ids to `.nuxt/desktop/shell.mjs`. An older
  `shell.mjs` without them gives empty lists.

## Consequences

- A plugin exposes a capability to the assistant by adding an action next to its channels, often
  calling the same function the channel calls.
- The panel's plugin can run any plugin's action. That is the point, and it is why the
  capability goes to that plugin only. The approval rule above keeps the user in charge of every
  change.
- Text from a page or from an action's result can steer Claude to read and to propose. A change
  still waits for the user. The approval card must show which action and which input.
- Commands (ADR 0006) stay renderer-only, and the assistant cannot run them yet (done since in ADR 0010). Doing that needs a
  main-to-renderer request with an answer, which the host does not have.
- Generative UI, meaning cards the agent renders in the chat (agent-native's `chatUI`, Google's
  A2UI), is not part of this. Actions return JSON data, and a renderer catalog can come later
  (done since in ADR 0011).
- UI refresh after a change is up to the plugin, through its own pushes. agent-native's change
  events are not ported.
