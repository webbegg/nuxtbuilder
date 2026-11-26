# @nuxtbuilder/plugin-jira

The open Jira Cloud tickets assigned to you, for an app page such as Indaface's Home.

- `<JiraTickets>`: a card listing the tickets (`assignee = currentUser() AND statusCategory != Done`,
  at most 50, the most recently updated). Clicking one opens it in the browser.
- **Order**: by each project's board (`/rest/agile/1.0/board?projectKeyOrId=…`, its own board or
  else the first listed, then its `configuration`): the last column first, the most recently
  updated first within a column, and the tickets in the board's done column (its last column with
  statuses, as Jira treats it) left out. Boards are read once per connection. Without a board, when
  it cannot be read, or from the Atlassian CLI: in progress before to do, then the latest update.
- **Settings → Integrations → Jira**: your site (`https://your-team.atlassian.net`), account email and a
  classic API token from [id.atlassian.com](https://id.atlassian.com/manage-profile/security/api-tokens).
  Connect checks them with Jira (`/rest/api/3/myself`) before storing anything. The token is kept in
  the plugin's encrypted `secrets` and never reaches the renderer; the site and email are plain
  `storage`. Scoped API tokens do not work against the site URL.
- **Atlassian CLI fallback**: with no API token set, the tickets come from
  `acli jira workitem search --json`, when `acli` is installed and signed in (`acli jira auth login`).
  It is looked up in `PATH` and in the Homebrew folders (`/opt/homebrew/bin`, `/usr/local/bin`),
  since an app started from the Finder does not get the shell's `PATH`.
- **Settings → Notifications → Jira**: a "New Jira tickets" switch (off by default) and which
  tickets count: assigned to me, in my projects (the projects of my open assigned tickets) or
  watched by me. The main module checks every 2 minutes while the app runs, and on waking up,
  through the API token or else the CLI; each new ticket shows an OS notification (`ctx.notify`,
  at most 5 per check) that opens it when clicked. The first check after turning the switch on or
  changing the scope only records the tickets already there, so it notifies nothing. Seen ticket
  keys (at most 500) are kept in `storage`.

- **Recent comments** (`plugin:jira:comments`, for a day assistant): Jira Cloud has no unread API,
  so it answers the comments by others from the last 7 days on your open assigned tickets that were
  updated in the last 7 days (`… AND updated >= -7d`, at most 20 tickets, then
  `/rest/api/3/issue/{key}/comment?orderBy=-created&maxResults=20` for each). Your own comments
  (matched by the `accountId` of `/rest/api/3/myself`) are left out. Newest first, at most 50, each
  `{ id, ticketKey, ticketSummary, author, body, created, url }`: `body` is the ADF turned into plain
  text (at most 2000 characters), `created` an ISO date and `url` `<site>/browse/<KEY>?focusedCommentId=<id>`.
  A ticket whose comments cannot be read is skipped; the others are still answered. It needs the API
  token: the Atlassian CLI lists tickets only, so it answers `{ source: 'cli', comments: [] }`. Read
  only: nothing is ever written to Jira.

## Channels

| Channel | Answers |
| --- | --- |
| `plugin:jira:connection` | `{ status: 'api-token', site, email }` or `{ status: 'none' }` |
| `plugin:jira:connect` | checks `{ site, email, token }` with Jira, stores it, answers the connection |
| `plugin:jira:disconnect` | removes the token, site and email, answers the connection |
| `plugin:jira:tickets` | `{ source: 'api' \| 'cli', tickets }`, or `{ source: 'none' }` with no token and no CLI |
| `plugin:jira:comments` | `{ source: 'api', comments }`, or `{ source: 'cli' \| 'none', comments: [] }` without a token |
| `plugin:jira:open` | opens a ticket key on the connected site (or the site the CLI listed it from) |
| `plugin:jira:notification-settings` | `{ newTickets, scope, available }`; `available` when a token or the CLI can check |
| `plugin:jira:set-notification-settings` | saves `{ newTickets, scope }`, answers as above |

## Actions for the assistant

The assistant panel's chat can run these (kit ADR 0009). They only read, so they run without an
approval card.

| Action | What it answers |
| --- | --- |
| `tickets` | The open tickets assigned to the user, as the `tickets` channel answers |
| `comments` | The latest comments by others on the user's open tickets (API token only) |

## Tests

`pnpm --filter @nuxtbuilder/plugin-jira test`: the main module against a fake Jira (`fetch`) and a
fake `acli` runner. The CLI's JSON output is not documented by Atlassian, so it is parsed
defensively (a bare array of issues, or `{ issues }`).
