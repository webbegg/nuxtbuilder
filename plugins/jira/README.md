# @nuxtbuilder/plugin-jira

The open Jira Cloud tickets assigned to you, for an app page such as Indaface's Home.

- `<JiraTickets>`: a card listing the tickets (`assignee = currentUser() AND statusCategory != Done`,
  at most 50, the most recently updated). Clicking one opens it in the browser.
- **Order**: by each project's board (`/rest/agile/1.0/board?projectKeyOrId=…`, its own board or
  else the first listed, then its `configuration`): the last column first, the most recently
  updated first within a column, and the tickets in the board's done column (its last column with
  statuses, as Jira treats it) left out. Boards are read once per connection. Without a board, when
  it cannot be read, or from the Atlassian CLI: in progress before to do, then the latest update.
- **Settings → General → Jira**: your site (`https://your-team.atlassian.net`), account email and a
  classic API token from [id.atlassian.com](https://id.atlassian.com/manage-profile/security/api-tokens).
  Connect checks them with Jira (`/rest/api/3/myself`) before storing anything. The token is kept in
  the plugin's encrypted `secrets` and never reaches the renderer; the site and email are plain
  `storage`. Scoped API tokens do not work against the site URL.
- **Atlassian CLI fallback**: with no API token set, the tickets come from
  `acli jira workitem search --json`, when `acli` is installed and signed in (`acli jira auth login`).
  It is looked up in `PATH` and in the Homebrew folders (`/opt/homebrew/bin`, `/usr/local/bin`),
  since an app started from the Finder does not get the shell's `PATH`.

## Channels

| Channel | Answers |
| --- | --- |
| `plugin:jira:connection` | `{ status: 'api-token', site, email }` or `{ status: 'none' }` |
| `plugin:jira:connect` | checks `{ site, email, token }` with Jira, stores it, answers the connection |
| `plugin:jira:disconnect` | removes the token, site and email, answers the connection |
| `plugin:jira:tickets` | `{ source: 'api' \| 'cli', tickets }`, or `{ source: 'none' }` with no token and no CLI |
| `plugin:jira:open` | opens a ticket key on the connected site (or the site the CLI listed it from) |

## Tests

`pnpm --filter @nuxtbuilder/plugin-jira test`: the main module against a fake Jira (`fetch`) and a
fake `acli` runner. The CLI's JSON output is not documented by Atlassian, so it is parsed
defensively (a bare array of issues, or `{ issues }`).
