# 7. An assistant panel in the shell, and the view context

Date: 2026-11-26. Status: accepted.

## Context

The user asked, mid-step: "instead a full chat view, can we add the feature to our core framework
to show in our apps an assistant right side panel with the context of the app and the current
view?" They chose "Streaming panel, full chat page stays". Core had no notion of what a page
shows, and nothing could sit beside every page.

## Decision

- Core owns the panel's chrome, `AppAssistantPanel`:
  - It is a right-side `UDashboardSidebar` in the shell's dashboard group, so it is resizable and
    its width and open state persist like the left sidebar's.
  - Below `lg` it becomes a slideover.
  - A navbar toggle and ⌘J (`useCommands`) show and hide it.
  - Hidden, it stays mounted at zero width, so the panel keeps its state, such as a running reply.
- A plugin fills it: `ctx.addAssistantPanel({ label, icon? }, component)`.
  - One per plugin and one per app. A second panel fails the build, naming both plugins.
  - The component renders in an error boundary with Try again, and a load that hangs fails after
    15 s.
- Core owns the view context:
  - A page calls `useViewContext().define({ title, describe })`. The definition lives with the
    component, and the last one defined wins.
  - The panel reads `snapshot()` or `text()`: the app's name (the document title), the page's
    path, the view's title, and `describe()`'s text.
  - `describe()` is read at that moment, cut at 8000 characters, and skipped if it throws.
- `useAssistantPanel()` lets a page check whether the app has a panel, and open it.
- ai-chat's panel, the host's push rule for it, and putting the context into turns are later
  steps (ADR 0008).

## Consequences

- Pages opt in to describing themselves. Without `define`, the assistant knows only the app and
  the path.
- `describe()` text goes to the assistant's provider, so pages must leave secrets out. The
  composable's doc says so.
- An app with two plugins that each add a panel must drop one of them. There is no config to pick
  between them yet.
