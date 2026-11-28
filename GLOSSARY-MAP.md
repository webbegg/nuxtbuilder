# Glossary map

One glossary per bounded context. Each context is a workspace package; its
decisions live in `<package>/docs/adr/`, system-wide ones in `docs/adr/`.

| Context | Glossary | Covers |
| --- | --- | --- |
| kit | [`packages/kit/GLOSSARY.md`](packages/kit/GLOSSARY.md) | Plugin API: plugin, contribution, channel, push channel, main module, main context, plugin options, plugin page, alert page, plugin data directory, folder picker, packaging hook, development seed, timer seam, clock change, OAuth session, tray part |
| core | `packages/core/GLOSSARY.md` | Nuxt layer: shell, appearance, settings |
| electron | `packages/electron/GLOSSARY.md` | Host: main process, preload, trusted sender, embedded Nitro |
| hello | `plugins/hello/GLOSSARY.md` | Example plugin |
| google-calendar | `plugins/google-calendar/GLOSSARY.md` | Meeting alerts: meeting, alert, sync |
| ai-chat | [`plugins/ai-chat/GLOSSARY.md`](plugins/ai-chat/GLOSSARY.md) | Claude chat: chat, unlinked chat, linked chat, linked folder, turn, transcript, access mode, approval, question, changed files, branch mode |
| assistant | [`plugins/assistant/GLOSSARY.md`](plugins/assistant/GLOSSARY.md) | Day assistant: briefing, inbox item, triage, snooze, discard, day plan |
| composio | [`plugins/composio/GLOSSARY.md`](plugins/composio/GLOSSARY.md) | Third-party connections: Composio key, toolkit, connected account, Connect Link, user id, session, tool, read-only list |
| quickstart | `apps/quickstart/GLOSSARY.md` | Reference app |
| indaface | `apps/indaface/GLOSSARY.md` | Desktop app that ships the meeting alerts |

Shared framework terms are defined once, in kit. Other glossaries link there instead of redefining them.
