# Kit

The plugin authoring API every NuxtBuilder plugin builds on. The framework terms that plugins,
the Nuxt layer and the host share are defined here once; other glossaries link here instead of
redefining them. API details live in the [kit README](README.md).

## Language

### Plugins

**Plugin**:
A Nuxt module created with `defineDesktopPlugin` that owns one namespace derived from its id:
pages under `/<id>/`, routes under `/api/_<id>/`, channels `plugin:<id>:<name>`.
_Avoid_: Extension, add-on, feature module

**Contribution**:
What a plugin hands the framework at build time through a hook, such as its main contribution
(id, main entry, channels and plugin options) or a Settings section.
_Avoid_: Registration, manifest entry

**Channel**:
A named IPC message, `plugin:<id>:<name>`, that the plugin declares and the renderer may invoke,
or listen to when the main module pushes on it.
_Avoid_: Event, topic, IPC route

**Push channel**:
The way a main module sends data to the plugin's own open pages without being asked: `ctx.push`
on a declared channel, received by `window.desktop.onPush`. Pages of other plugins never get it.
_Avoid_: Event bus, broadcast, subscription, stream

**Main module**:
The plugin's Electron main-process half: a register function, typed by `defineDesktopMain`, that
receives the main context.
_Avoid_: Backend, main plugin, server half

**Main context**:
The `DesktopMainContext` the host passes to a main module: handlers, the push channel, hooks,
tray, alerts, secrets, storage, sign-in, the plugin data directory, the folder picker, plugin
options and the development seed.
_Avoid_: Host API, plugin API

**Plugin options**:
The plugin's `defaults` merged under the app's `nuxt.config` entry for it, JSON-serializable, and
given to the main module as `ctx.options` in the main bundle only.
_Avoid_: Plugin config, plugin settings (settings are what the user changes at runtime)

**Plugin page**:
A page a plugin adds with `ctx.addPage`, under its `/<id>/` prefix.
_Avoid_: Plugin route, plugin view

**Nav item**:
A link to one of the plugin's pages, added with `ctx.addNavItem`: an entry in the app's sidebar
(when the app turns the sidebar shell on) and a "Go to" command in the command palette.
_Avoid_: Menu item (the application menu is the host's), sidebar link, route entry

**Assistant panel**:
The one panel a plugin adds to the right of every page (`ctx.addAssistantPanel`), shown and
hidden with the navbar toggle or ⌘J.
_Avoid_: Side chat, drawer, copilot

**View context**:
What the user is looking at, for the assistant panel. It is the app, the page and what the page
says it shows (`useViewContext().define`).
_Avoid_: Page state, screen data

**Settings page**:
A plugin's own section of the Settings modal, added with `ctx.addSettingsPage` and named after
the plugin. A **Settings section** (`ctx.addSettingsSection`) is a block inside a built-in one.
_Avoid_: Plugin settings tab, settings panel

**Alert page**:
A plugin page added with `ctx.addAlertPage` for the plugin's alert window, rendered without the
app shell.
_Avoid_: Popup page, notification page

**Plugin data directory**:
The plugin's own folder for the files it keeps, `<userData>/plugin-data/<plugin id>`, created by
the host before the main module registers and given as `ctx.dataDirectory`; no two plugins share
one.
_Avoid_: Plugin folder, data path, workspace (a workspace is the user's own folder)

**Folder picker**:
The system folder dialog a main module opens through `ctx.pickFolder` to ask the user for a
folder; it resolves with the folder, or with nothing when the user cancels.
_Avoid_: Directory dialog, folder chooser, file picker

**Packaging hook**:
The module a plugin names in its `package.json` (`nuxtbuilder.packaging`) that lists the files a
packaged app ships for it outside the asar, such as a program the main module runs.
_Avoid_: Build hook, extra resources, postinstall

**Development seed**:
Sample data a plugin loads instead of its real data when its id is listed in
`NUXTBUILDER_DEV_SEED`, reported as `ctx.devSeed`, never in a packaged app.
_Avoid_: Fixture data, mock mode, demo mode

### Time

**Timer seam**:
The `DesktopTimers` interface a main module schedules through, with `nodeTimers` as the real
implementation and the fake clock's timers in tests.
_Avoid_: Scheduler, timer wrapper

**Clock change**:
A jump of the wall clock or a change of the time zone, which the host reports through
`onClockChange`; ordinary time passing and sleep are not clock changes.
_Avoid_: Time change, clock drift

### Accounts

**OAuth session**:
A plugin's lasting sign-in to an OAuth provider, kept by `createOAuthSession` on top of
`ctx.signIn`: the stored refresh token, the current access token and the account state.
_Avoid_: Login, auth, token store

### Updates

**Update notice**:
The navbar pill a packaged app shows once its GitHub repository (`desktop.updates`) has a newer
published release; it opens the release page and installs nothing.
_Avoid_: Auto-update, updater (it updates nothing)

### Deep links

**Deep link**:
A URL of the app's own scheme (`desktop.protocol`) that opens the app at a page or a Settings
section, and does nothing else.
_Avoid_: URL handler, custom protocol action

### App icon

**Badge count**:
A plugin's count on the app icon (`ctx.badge`), such as approvals waiting on the user. The icon
shows the total of every plugin's count.
_Avoid_: Unread count, notification count, dock count

### Tray

**Tray part**:
One slice of a plugin's single tray group, made by `createTrayParts`, that sets and clears only
its own items, in creation order.
_Avoid_: Tray section, sub-group
