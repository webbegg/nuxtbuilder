# 1. Nav items as build-time data, and a sidebar shell apps opt into

Date: 2026-11-25. Status: accepted.

## Context

Plugin pages could only be reached through links each app wrote by hand: the shell had no
navigation and no command palette. The reference app (t3code) shows the value of a persistent,
resizable sidebar plus a ⌘K palette. Existing apps (indaface, quickstart) have navbar-only layouts
their users know.

## Decision

- Plugins declare **nav items** at build time with `ctx.addNavItem({ label, icon?, to? })`, the same
  way as Settings sections: data pushed through a typed hook (`desktop:nav-items`), collected by
  core into `#build/desktop/nav-items`. `to` must be one of the plugin's own pages; the kit checks
  it with the same rules as `addPage`.
- Nav items are data only (label, icon, path). Commands with behavior (functions) are not part of
  this contract; they would need a runtime registration API, decided separately.
- The sidebar is **opt-in per app** (`appConfig.shell.sidebar: true`); without it the shell is
  unchanged. The ⌘K palette is always on: it changes no layout and lists the nav items, the
  Settings sections and the color modes.

## Consequences

- A plugin adds one line to appear in every app's navigation; apps keep control of their layout.
- Adding a method to `DesktopPluginContext` is additive for plugins, but any hand-written fake of the
  context must add it too.
- Ordering is plugin order; there is no `order` field until an app needs one.
