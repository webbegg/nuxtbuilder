# 8. The assistant panel's plugin pushes to every page of the main window

Date: 2026-11-26. Status: accepted.

## Context

The assistant panel (ADR 0007) is beside every page of the main window, and the plugin that
fills it streams replies with `ctx.push`. Until now a push reached only windows that showed one of
the plugin's own pages (`/<id>` and below). The preload also refused, on any other page, to
subscribe to the plugin's channels. A panel showing a reply on `/notes` would get nothing.

## Decision

- Core generates `.nuxt/desktop/shell.mjs` with `{ assistantPanel: <plugin id> | null }`. It is data
  only, and the Electron main and preload builds read it through `#desktop/shell`.
- Main (`createPluginPush`): that plugin's pushes also go to the main window, on any page of the
  Nuxt origin. Every other window still gets them only on the plugin's own pages. Other plugins'
  pushes are unchanged.
- Preload (`createOnPush`): any page can subscribe to that plugin's declared channels, and its
  pushes are not dropped when the page changes. Other plugins' channels are unchanged, and
  undeclared channels are refused as before.

## Consequences

- Any page in the main window can now listen on the panel plugin's channels. Plugins' renderer
  code already shares one page and one JavaScript realm, so the page rule never isolated plugins
  from each other there: it kept pushes from reaching pages that had no use for them. This
  exception follows where the panel is.
- What the panel plugin pushes may be read by code on any page, so it must not push what it would
  not show in the panel.
- Alert windows are not the main window. They still get the panel plugin's pushes only on its own
  pages.
- The owner is fixed at build time, as the panel is. A packaged app cannot be pointed at another
  plugin at runtime.
