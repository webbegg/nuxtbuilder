# @nuxtbuilder/plugin-assistant

A day assistant: a briefing of the calendar and the unread GitHub and Jira items, a plan for the free
time, and snooze and discard for the items. Terms are defined in the [glossary](GLOSSARY.md).

This first part holds the unread inbox and what the user snoozed or discarded, kept on this machine.

## Inbox and triage

- `inbox` (`@nuxtbuilder/plugin-assistant/inbox`) merges `plugin:github:unread`,
  `plugin:jira:comments` and the Jira tickets into `InboxItem[]`, newest first, and reports the
  sources that are not connected (`missing`: `github`, `jira-comments`, `jira`). Its input shapes are
  minimal copies of those channels' answers, so it depends on no other plugin.
- `triage` (`@nuxtbuilder/plugin-assistant/triage`) holds the rules: `snooze` (`1h`, or `tomorrow` =
  09:00 of the next local day), `discard`, `restore`, `visible` (a discarded item stays hidden unless
  it has newer activity; a snoozed one is hidden until its time or newer activity), `prune` (drops the
  entries triaged over 30 days ago, by their `at`) and `parseTriage`.
- **Storage**: `triage.json` in the plugin's data folder, on this machine only, written to a
  temporary file then renamed (the temporary file is removed if that fails). GitHub and Jira are
  never written to. A missing file is nothing triaged. A file that is not valid JSON, or not an
  object, is renamed to `triage.json.corrupt-<epoch ms>` before starting from nothing. A file that
  cannot be read (permissions, disk error) makes every channel reject with "The snoozed and
  discarded items could not be read (<code>). Nothing was changed.", and nothing is written.

## Channels

| Channel | Takes | Answers |
| --- | --- | --- |
| `plugin:assistant:triage` | nothing | the triage: `{ [item key]: { state: 'snoozed', until, updatedAt, at } \| { state: 'discarded', updatedAt, at } }` (`at`: when it was triaged) |
| `plugin:assistant:snooze` | `{ key, updatedAt, preset: '1h' \| 'tomorrow' }` | the triage after it |
| `plugin:assistant:discard` | `{ key, updatedAt }` | the triage after it |
| `plugin:assistant:restore` | an item key | the triage after it |

Every argument is validated; a malformed one rejects and stores nothing.

## Tests

`pnpm --filter @nuxtbuilder/plugin-assistant test`: the inbox merge, the triage rules, and the main
module against a temporary data folder.
