# 8. The assistant panel's plugin pushes to every page of the main window

Date: 2026-11-26. Status: accepted.

## Context

The assistant panel (ADR 0007) is beside every page of the main window, and the plugin that
fills it streams replies with `ctx.push`. Until now a push reached only windows that showed one of
the plugin's own pages (`/<id>` and below). The preload also refused, on any other page, to
subscribe to the plugin's channels. A panel showing a reply on `/notes` would get nothing.

## Decision

- Core generates `.nuxt/desktop/shell.mjs` with `{ assistantPanel: <plugin id> | null }`. It is data
  only, and the Electron main and preload builds read it through `#desktop/shell`. (Later ADRs add
  fields: `pages` and `settingsSections` in ADR 0009, `plugins` in ADR 0013.)
- Main (`createPluginPush`): that plugin's pushes also go to the main window, on any page of the
  Nuxt origin. Every other window still gets them only on the plugin's own pages. Other plugins'
  pushes are unchanged.
- Preload (`createOnPush`): any page can subscribe to that plugin's declared channels, and its
  pushes are not dropped when the page changes. Other plugins' channels are unchanged, and
  undeclared channels are refused as before.

## Consequences

- We knowingly drop a filter for the panel plugin. Any code in the main window, on any page and
  from any plugin, can now listen on its channels and read what it pushes. For ai-chat that is
  the streamed replies, and later the turns that carry the page's context (ADR 0007).
  - The page rule was a delivery filter in both main and preload. It was not a wall between
    plugins: their renderer code already shares one page and one JavaScript realm, so any of
    them could reach another's page state, its IPC calls (which have no page rule) and the DOM.
  - The exception cannot be narrowed to the panel component, because the preload sees only the
    page, not which component subscribes.
- The panel plugin must not push what it would not show in the panel.
- Alert windows are not the main window, so main still sends them the panel plugin's pushes only
  on its own pages. They load the same preload, so another plugin's alert page can subscribe to
  the panel plugin's channels without an error, but nothing arrives there.
- A `blob:` URL the origin created reports the same origin but is not one of its pages, so the
  main window gets nothing while showing one.
- The owner is fixed at build time, as the panel is. A packaged app cannot be pointed at another
  plugin at runtime.
- An app prepared by an older version has no `shell.mjs`. Its Electron build stops with the hint to
  run `nuxt prepare` again.
