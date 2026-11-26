# 2. A badge count per plugin, summed on the app icon

Date: 2026-11-25. Status: accepted.

## Context

A plugin that waits on the user had no way to say so while the window was in the background.
ai-chat's turns, for example, can stop on an approval or a question. The reference app (t3code)
shows such waits on the Dock icon. Electron has a single app-wide count (`app.setBadgeCount`),
but several plugins may each have something waiting.

## Decision

- `DesktopMainContext.badge` gets `set(count)` and `clear()`, bound to the plugin like `tray`.
  Each plugin sets only its own count, and the host shows the total of every registered plugin's
  count, re-shown on each change.
- A count is a non-negative integer. `checkBadgeCount` is the one check, shared by the host and
  `fakeDesktopMainContext`, and anything else throws, naming the plugin on the host.
- Counts only: no text badges (`app.dock.setBadge('!')`). Text from several plugins cannot be
  combined, and Linux launchers show counts only.
- ai-chat is the first user: the approvals and questions its turns wait on.

## Consequences

- Additive for plugins. A hand-written `DesktopMainContext` (not the fake) must add `badge`.
- Windows shows no count, so the badge never replaces a notification for something urgent.
- In background mode the Dock icon, and so the badge, shows only while the main window is open.
  The tray is where a background app signals instead.
