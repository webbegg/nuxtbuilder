# 6. Commands and shortcuts are registered at runtime, in core

Date: 2026-11-26. Status: accepted.

## Context

The ⌘K palette offered only fixed groups: pages, Settings sections and color modes. Pages and
plugins had no way to offer an action ("New chat") in it or on a key. Step 3 of the UI polish
deferred a runtime `addCommand` and a keybinding dispatcher. The reference app (t3code) has a
command registry with user-editable keybindings and "when" contexts. The user chose "own sections
+ commands + shortcuts".

## Decision

- Commands live in the renderer: `useCommands().register({ id, label, icon?, shortcut?,
  whileTyping?, run })` in core. The kit has no build-time `addCommand`, because a command needs a
  function from the page or the plugin's client code. A plugin that wants an app-wide command
  registers it in a Nuxt plugin.
- A command registered in a component's setup goes away with the component. This lifetime stands
  in for t3code's "when" contexts: a page's commands exist while the page shows.
- If two commands share a shortcut, the one registered last wins, so a page can take over a key.
  Registering an id again replaces the earlier command.
- Nuxt UI's `defineShortcuts` dispatches the keys, from the palette component, so there is no
  second keyboard layer.
  - It ignores keys while the user types in a field, unless the command sets `whileTyping`.
  - It maps `meta` to ⌘ on macOS and Ctrl elsewhere.
- Shortcuts the window never receives, or that the shell already uses, are refused at
  registration: ⌘K, ⌘, and the host menu's accelerators.
- The palette shows a command's keys at any window width. Nuxt UI hides them below `lg`.

## Consequences

- Users cannot rebind keys yet. A keybindings section in Settings could later write overrides
  keyed by command id.
- Commands are per window: an alert window has none.
- A failing command is logged, never thrown from a key press.
