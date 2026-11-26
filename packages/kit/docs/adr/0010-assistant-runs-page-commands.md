# 10. The assistant runs the page's commands

Date: 2026-11-26. Status: accepted.

## Context

ADR 0009 gave the assistant every plugin's main-process actions. The ⌘K palette's commands
(ADR 0006) were still out of its reach. They live in the renderer: a page or a client plugin
registers them with a function (`useCommands().register`), and they come and go with the page.
The agent runs in the main process, and the host could push to a page but not ask it something
and wait for the answer. agent-native's agent can run the UI's actions; this is the same idea for
the commands a user can already run from ⌘K.

## Decision

- **The page publishes its commands.** A client plugin in core watches `useCommands()` and calls
  `window.desktop.setCommands([{ id, label }])` whenever the list changes. The host keeps the
  list it last got from the main window, and ignores every other window.
  - A command with `assistant: false` is left out, such as the panel's own "Show or hide".
  - The list is at most 100 commands. Ids and labels are text of at most 100 characters.
- **The host asks, and the page answers.**
  - `runCommand(id)` sends `desktop:run-command` with a request id to the main window.
  - The preload calls the page's `onRunCommand` listener with the id, waits for it, and answers on
    `desktop:command-done`.
  - The host accepts the answer only from the main window, and only for a request it sent.
  - The page never sees the request id.
  - The request fails when the command is not in the list, when the page does not answer within
    10 s, when the caller's signal aborts, and when the page has no listener.
- **The kit:** `DesktopAssistant` gains `commands()` and `runCommand(id, { signal }?)`. Like the
  rest of `ctx.assistant`, only the assistant panel's plugin gets them.
- **ai-chat** adds two actions on top, so its approval rules stay the ones of ADR 0009:
  - `list-commands`, read-only: the commands the shown page offers now.
  - `run-command`, which changes something: the user approves each run on the card, which
    shows the command's id.

## Consequences

- A command takes no input, so the assistant can only do what the user could do from ⌘K. A
  command that needs input opens its own form.
- The list follows the page. After the assistant opens another page, it lists the commands again.
- The answer says only whether the command ran. What changed shows on the page, and through the
  plugins' actions.
- One window: alert windows have no commands, and a command never runs in them.
