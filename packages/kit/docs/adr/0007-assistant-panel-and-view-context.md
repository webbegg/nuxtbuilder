# 7. An assistant panel in the shell, and the view context

Date: 2026-11-26. Status: accepted.

## Context

The user asked, mid-step: "instead a full chat view, can we add the feature to our core framework
to show in our apps an assistant right side panel with the context of the app and the current
view?" They chose "Streaming panel, full chat page stays". Core had no notion of what a page
shows, and nothing could sit beside every page.

## Decision

- Core owns the panel's chrome, `AppAssistantPanel`:
  - It is the shell's own `<aside>` on the right of the dashboard row: resizable from its left
    edge, with its open state and width persisted under `nuxtbuilder-assistant-panel`.
  - Below `lg` it shows over the page.
  - A navbar toggle and ⌘J (`useCommands`) show and hide it.
  - It is mounted once and stays mounted while hidden, so the panel keeps its state, such as a
    running reply.
  - It is not a Nuxt UI `UDashboardSidebar`, because every dashboard sidebar answers the global
    `dashboard:sidebar:toggle` and `dashboard:sidebar:collapse` hooks: the left sidebar's collapse
    button would collapse it too. Its slideover also mounts the content a second time.
    `UDashboardPanel` puts its resize handle on its right edge, which for this panel is the
    window's edge.
- A plugin fills it: `ctx.addAssistantPanel({ label, icon? }, component)`.
  - One per plugin and one per app. A second panel fails the build, naming both plugins.
  - The component renders in an error boundary with Try again, and a load that hangs fails after
    15 s.
- Core owns the view context:
  - A page calls `useViewContext().define({ title, describe })` in a component's setup. The
    definition lives with the component, and the last one defined wins. Outside a component it
    throws, since nothing would remove it.
  - The app name, the title and the path go in quoted, on one line each and cut when long, so text
    the user typed cannot read as more instructions.
  - The panel reads `snapshot()` or `text()`: the app's name (the document title), the page's
    path, the view's title, and `describe()`'s text.
  - `describe()` is read at that moment, cut at 8000 characters, and skipped if it throws.
  - `title` is the current view's title as a computed value, without calling `describe()`, so
    the panel can name what it shares (added with ai-chat's context in turns).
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
