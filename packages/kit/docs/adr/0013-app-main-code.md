# 13. An app's own main-process code

Date: 2026-11-27. Status: accepted.

## Context

ADR 0009 gave the assistant the actions of every plugin's main module. An app had no main module
of its own. So an app that wanted one action for its assistant had to make a plugin: a package,
`defineDesktopPlugin`, a module entry. `apps/agentic-app` said so in its README. agent-native lets
an app add its actions directly; we want the same, without a second way to run main-process code.

## Decision

- **`desktop.main` in the app's `nuxt.config`.** `{ entry, channels? }`: a module, relative to the
  app root, whose default export is a `defineDesktopMain` register, like a plugin's `main.entry`.
- **It runs as one more contribution, with the id `app`.** The collector adds it after the
  plugins' contributions. So it gets the same `DesktopMainContext` as a plugin, and the host needs
  no change:
  - its actions are `app__<name>`, and the assistant gets them with the plugins' (ADR 0009);
  - its channels are `plugin:app:<name>`, checked like a plugin's, and the preload allows them;
  - its storage, secrets and data directory are its own, under the id `app`.
- **The build fails** when the entry is not a file or a channel is not `plugin:app:<name>`. It
  also fails for a plugin with the id `app`, whether or not the app sets `desktop.main`: the id is
  the app's, so it can add main code later without renaming a plugin.
- **The app's pushes reach the app's own pages** (decided 2026-11-27). A plugin's pushes reach its
  pages, `/<id>` and below. The app's pages are every other page of the origin, so every plugin
  declares its id (the `desktop:plugins` hook, main code or not) and `shell.mjs` lists them. The
  main process sends an `app` push to every window showing a page that is no plugin's, and the
  preload lets such a page listen on `plugin:app:*`. Plugin pages never get the app's pushes. An
  older `shell.mjs`, without the list, keeps the app to `/app` pages.
- **`main` stays out of `app-config.mjs`.** The host reads the rest of `desktop` as config; the
  entry is built into the main bundle, as a plugin's is.

## Consequences

- An app adds an action with one file and one config line. `apps/agentic-app/desktop/main.ts` adds
  a note the assistant reads, and writes with the user's approval. Home shows it, and a write
  pushes the new text there at once.
- The app depends on `@nuxtbuilder/kit`, and on zod when its actions take input, as a plugin does.
- `alerts` stay scoped to a contribution's own pages, `/<id>` and below: for the app, `/app`.
- Routes match any case, so the page check lower-cases the path: `/Tasks` is the tasks plugin's.
- The collector now refuses a channel that is not `plugin:<own id>:*`, so no contribution can take
  the app's channels.
- What counts as a plugin's page is `/<id>` and below. A page a plugin adds elsewhere, through
  plain `nuxt/kit`, counts as the app's. Plugins are code the app chose to run, and every page
  shares one renderer, so this scoping keeps pushes where they belong; it does not isolate code.
- In a layer, `desktop.main.entry` resolves against the app that builds, not the layer, as Nuxt
  merges `desktop` into one section. A layer that brings main code should be a plugin.
- The app's main code is not type-checked by the app's `typecheck`, which covers the Nuxt side. The
  Electron build compiles it.
