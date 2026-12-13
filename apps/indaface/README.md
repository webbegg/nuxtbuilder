# Indaface

A personal day dashboard for the desktop: your calendar, Jira tickets and GitHub pull requests in one place, with meeting alerts and a Claude day assistant.

## Screenshots

Dark mode, from a fresh run with nothing connected (an empty profile, no Google, Jira or GitHub account). Home is empty, and the alert is for a sample meeting.

![Home on first run: the day assistant, Google sign-in not configured, and the Jira tab asking to connect](screenshots/home.png)

Home before anything is connected: the day assistant card, the Google Calendar notice and the Jira / GitHub tabs.

![A meeting alert for a sample meeting](screenshots/meeting-alert.png)

A meeting alert for a sample meeting (`NUXTBUILDER_DEV_SEED=google-calendar`): Join, OK and Snooze.

## What it shows

Indaface is a background (tray) app. Home is a day dashboard: Now / Next, the day at a glance, an
hour grid, the Jira and GitHub lists, and the day assistant. Its plugins:

| Plugin | What it brings |
| --- | --- |
| [google-calendar](../../plugins/google-calendar/README.md) | Google sign-in, Calendar sync, meeting alerts and Home's agenda |
| [jira](../../plugins/jira/README.md) | The open Jira tickets assigned to you |
| [github](../../plugins/github/README.md) | Your pull requests, from the GitHub CLI |
| [planner](../../plugins/planner/README.md) | Your tickets and pull requests placed on the day's free time |
| [ai-chat](../../plugins/ai-chat/README.md) | Claude, with your own Anthropic API key or Claude Code login |
| [assistant](../../plugins/assistant/README.md) | Home's day assistant: a briefing of your calendar and unread GitHub and Jira items, and a plan |

## Run it

```bash
pnpm install                  # from the workspace root
pnpm --filter indaface dev    # nuxt dev + electron-vite dev; Ctrl-C stops both
```

It starts in the tray with no window: use the tray's Open. Google sign-in needs an OAuth client (see
[Google sign-in](#google-sign-in)); without one the app still runs.

## About this app

The Indaface desktop app: a Nuxt app that extends the `@nuxtbuilder/core` layer and owns its
Electron config. It started as a copy of [`apps/quickstart`](../quickstart/README.md), without the
hello example plugin.

| File | Role |
| --- | --- |
| `nuxt.config.ts` | `extends: ['@nuxtbuilder/core']`; feature plugins go in `modules`; the `desktop` section turns open at login on by default |
| `app/pages/index.vue` | The app's own content; a same-named file overrides the layer's. Home (`index.vue`) shows the greeting and date in its bar, then the day dashboard (Now / Next, day at a glance, hour grid of today or tomorrow), `<GoogleCalendarAgenda>` from the google-calendar plugin, with `<WorkPanel>` in place of the day at a glance, and the day assistant card `<AssistantBriefing>` above it |
| `app/components/WorkPanel.vue`, `WorkPanelTabs.vue` | Home's glance card: the words "Jira" and "GitHub" switch between `<JiraTickets>` and `<GithubPullRequests>` (a dot on "GitHub" marks pull requests that need you); on wide windows it fills the left column and scrolls its list |
| `electron.vite.config.ts` | `defineDesktopConfig()` from `@nuxtbuilder/electron/vite` |
| `electron-builder.yml`, `build/` | The app's identity (`appId: com.indaface.app`) over the framework's base packaging config, and its icons |
| `eslint.config.mjs` | `withNuxt(...appLintConfig)`, with `appLintConfig` from `@nuxtbuilder/core/eslint` |
| `package.json` | Scripts and `main: ./out/main/index.cjs`; all dependencies are `devDependencies` |
| `.env.example` | The Google OAuth client variables; copy it to the git-ignored `.env.local` |

Indaface runs as a background (tray) app: `desktop` in `nuxt.config.ts` declares background
mode and the tray (`build/trayTemplate.png` plus its `@2x`, a macOS template image, and the tooltip
"Indaface"). It starts with only the tray icon and no Dock icon; the tray's Open shows the main
window. The framework's base packaging config ships the tray icon; it is not listed in
`electron-builder.yml`.

Features belong in plugins, not in `app/`: a plugin carries its pages, components, API routes and
Electron IPC handlers as one unit. Adding one takes a `devDependency` and a `modules` entry; see
[Writing a plugin](../../docs/writing-a-plugin.md). Indaface adds
[`google-calendar`](../../plugins/google-calendar/README.md), its meeting alerts and the Home day dashboard,
[`jira`](../../plugins/jira/README.md), the Jira tickets assigned to you, and
[`github`](../../plugins/github/README.md), your pull requests from the GitHub CLI,
[`planner`](../../plugins/planner/README.md), your tickets and pull requests placed on the day's free time,
[`ai-chat`](../../plugins/ai-chat/README.md), Claude with your own Anthropic API key (Settings → General) or
Claude Code login, and [`assistant`](../../plugins/assistant/README.md), Home's day assistant: a briefing
of your calendar and unread GitHub and Jira items, snooze and discard, and a plan you can apply to the
planner. Nothing is sent to Claude until you press *Brief my day*. `ai-chat` ships the Claude Agent SDK's
program with the packaged app (its packaging hook), as in the quickstart; installing the app's
dependencies on the build machine's platform is enough.

## Development

```bash
pnpm install                  # from the workspace root
pnpm --filter indaface dev    # nuxt prepare, then nuxt dev + electron-vite dev; Ctrl-C stops both
NUXTBUILDER_DEV_SEED=google-calendar pnpm --filter indaface dev   # also seeds two due meetings: an alert opens
```

### Google sign-in

Sign-in needs a Google Cloud OAuth client of type "Desktop app" with the Google Calendar API
enabled. No client is committed: copy `.env.example` to `.env.local` (git-ignored) and set
`MAIN_VITE_GOOGLE_CLIENT_ID` and `MAIN_VITE_GOOGLE_CLIENT_SECRET`. `nuxt.config.ts` reads them
when the app is built (with Vite's `loadEnv`, the same files electron-vite reads), in `dev` and in
packaged builds alike, and passes them as the plugin's `googleCalendar` options (`dev` runs
`nuxt prepare` first, so the main process starts with the values from the current `.env.local`). Plugin options
are written into the main bundle only, never into the page code, so a packaged app carries the
client it was built with; environment variables of the same name work too (for CI).
Google documents a Desktop-app client secret as not confidential, so shipping it is expected.
Without a client id the app runs, and Settings and the tray say sign-in is not configured.

With the consent screen in "Testing", Google expires refresh tokens after 7 days; set it to
"Published" (unverified is fine for personal use, up to 100 users) to stay signed in.

An agent can run and drive it with the framework's run driver, `nuxtbuilder-run` (see
[Run driver for agents](../../packages/electron/README.md#run-driver-for-agents-nuxtbuilder-run));
[`.claude/skills/run-indaface`](.claude/skills/run-indaface/SKILL.md) wraps it with Indaface's
product checks (the meeting alert, the tray and the Dock).

## Desktop build

```bash
pnpm --filter indaface build:unpack   # unpacked app in apps/indaface/dist/
pnpm --filter indaface build:mac      # or build:win / build:linux, on that OS
```

How the build and the embedded Nitro server work is described in the
[quickstart README](../quickstart/README.md#desktop-build).
Every script in `package.json` calls the framework's `nuxtbuilder` CLI; its commands are listed in
the [quickstart README](../quickstart/README.md#scripts).

## Before shipping

- `author` in `package.json` and `linux.maintainer` (set by the framework's base packaging config)
  are still template values.
- The icons in `build/` and `public/favicon.ico` are the template's.
- Code signing and notarization are not configured (`notarize: false`).
- Set the Google OAuth client for the release build (see [Google sign-in](#google-sign-in)).
- The workspace CI lints and typechecks this app, but its build step only builds the quickstart.
