# @nuxtbuilder/plugin-assistant

A day assistant: a briefing of the calendar and the unread GitHub and Jira items, a plan for the free
time, and snooze and discard for the items. Terms are defined in the [glossary](GLOSSARY.md).

The plugin's one component is the [Home card](#the-home-card). It reads the other plugins' channels,
builds the prompt with the pure modules below, asks Claude through ai-chat's `plugin:ai-chat:ask`
(the API key never reaches the page) and applies the plan through the planner's channels. Results
come back through `invoke`; nothing is streamed.

## The Home card

`<AssistantBriefing>` (registered under the `Assistant` prefix with `ctx.addComponentsDir`) is a card
for a page such as Indaface's Home. It needs the `ai-chat`, `google-calendar`, `github`, `jira` and
`planner` plugins in the app for everything it shows; a source that is not installed or not
connected is left out, and the card names it in one quiet line. A source that failed or is too slow
is reported apart, with its reason (see *Sources that fail* below).

- **"Brief my day"** is the only thing that asks Claude: nothing is sent when the page loads, because
  each briefing uses the user's Claude usage. It reads, at once, today's agenda, the unread GitHub
  notifications and pull requests, the Jira comments and tickets, the triage and the planner's
  placements; builds the inbox and the free spots left today (`daySummary`, from now on); and asks
  for the briefing. While it waits the card shows a loading state. *Brief again* is disabled while
  a follow-up or an Apply is running, and a follow-up or an Apply that was started for an earlier
  briefing drops its result (a generation counter, `createGeneration`): it never lands on the
  new one. The planner is still told (`applied`) when such an Apply saved.
- **Sources that fail**: each source has a deadline of 20 s (`SOURCE_DEADLINE_MS`, a parameter of
  `fetchSources`); the briefing goes on without a source that does not answer in time. A source
  that answers "not connected" keeps the quiet line, "Left out (not connected): GitHub, Jira
  comments." One that rejected or timed out is shown on its own line in the channel's own words,
  such as "GitHub notifications could not be read: The GitHub CLI could not list your unread
  notifications (...). Sign in with `gh auth login`." or "Jira tickets did not answer in 20 s."
  Nothing is logged.
- **Summary and highlights**: Claude's Markdown is shown as plain text, never as HTML, and so are
  the GitHub and Jira texts; the highlights point at inbox items.
- **Inbox**: the items not set aside, each with *Snooze 1h*, *Snooze until tomorrow* and *Discard*
  (the `plugin:assistant:*` channels; the list follows the answered triage at once). *Hidden (n)*
  lists the items set aside, each with *Restore*. A title opens its item only through a channel that
  takes it: a pull request by `plugin:github:open`, a Jira ticket (or comment) by `plugin:jira:open`;
  other items (an issue, say) have no link.
- **Proposed plan**: the placements that fit (task, free spot's time range, why), and one line on
  how many were skipped and why. *Apply to planner* reads the planner's placements, adds the plan
  and saves them with `plugin:planner:save` as plain JSON (a reactive object cannot be cloned on
  its way to the main process). The planner answers the placements it stored (it keeps today's
  only), and the card emits `applied` with those. `applyOutcome` counts how many of the plan's
  tasks are in them: all, "Saved to the planner."; some, "The planner kept 1 of 2 tasks: the day may
  have changed. Brief again for the rest."; none, an error, "The planner kept none of these tasks: the
  day may have changed. Brief again." (the plan is not marked applied). The tasks carry
  the ids the Jira and GitHub rows give the planner (`jira:ABC-1`, `github:owner/repo#3`), so a
  placement made here is the one a drag would make.
- **Follow-up**: a question box that asks on the briefing's session, keeping the latest session and
  listing the questions and answers.
- **Errors**: when `ask` rejects (no API key and no Claude Code login, a rate limit...) the card
  shows the message and an *Open Settings* button (it opens Settings → Claude, ai-chat's own page with its API key).

The orchestration is in `src/day.ts`, free of Vue and tested with a fake `invoke`; the components
only show its state.

## Inbox and triage

- `inbox` (`@nuxtbuilder/plugin-assistant/inbox`) merges `plugin:github:unread`,
  `plugin:jira:comments` and the Jira tickets into `InboxItem[]`, newest first, and reports the
  sources that are not connected (`missing`: `github`, `jira-comments`, `jira`). Its input shapes are
  minimal copies of those channels' answers, so the plugin depends on no other plugin.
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

## Briefing, plan and follow-up

- `briefing` (`/briefing`): `briefingPrompt` turns the day (meetings, free spots with their ids,
  visible inbox items, candidate tasks) into the text Claude briefs from, inside a `<data>` block the
  system prompt tells it not to obey; `BRIEFING_SCHEMA` is the JSON schema of the answer; `briefingFrom`
  validates it (`{ summary, highlights, plan }`, malformed entries dropped); `briefingRequest` is the
  `ask` request.
- `plan` (`/plan`): `validatePlan` checks each proposed placement against the free spots, the tasks
  and the planner's rules (a spot holds one task plus one per whole hour; a task once per spot),
  after the placements accepted before it, and says why the others were dropped (`unknown-task`,
  `unknown-spot`, `already-here`, `full`); `applyPlan` adds the accepted ones to the planner's
  placements, keeping everything already there. Save the result with `plugin:planner:save`, which
  replaces all placements.
- `followup` (`/followup`): `followupRequest(session, question)` builds the `ask` request that
  resumes the briefing's session.

## Channels

| Channel | Takes | Answers |
| --- | --- | --- |
| `plugin:assistant:triage` | nothing | the triage: `{ [item key]: { state: 'snoozed', until, updatedAt, at } \| { state: 'discarded', updatedAt, at } }` (`at`: when it was triaged) |
| `plugin:assistant:snooze` | `{ key, updatedAt, preset: '1h' \| 'tomorrow' }` | the triage after it |
| `plugin:assistant:discard` | `{ key, updatedAt }` | the triage after it |
| `plugin:assistant:restore` | an item key | the triage after it |

Every argument is validated; a malformed one rejects and stores nothing.

## Tests

`pnpm --filter @nuxtbuilder/plugin-assistant test`: the inbox merge, the triage rules, the briefing
prompt and output check, the plan validation and merge, the follow-up request, and the main module
against a temporary data folder, and the Home card's orchestration (`day.test.ts`): the candidate
tasks and their ids, the free spots, reading the sources, the briefing and its plan check, the
follow-up, the triage calls, the apply payload and which items can be opened. The components have no
tests of their own: the repository has no component test setup.
