# @nuxtbuilder/plugin-composio

Third-party connections through [Composio](https://composio.dev), with the user's own key (kit
ADR 0014). One plugin reaches the apps Composio connects (Linear, Notion, Slack, and many more)
instead of one plugin per service. Composio runs the sign-in, keeps the tokens and runs each tool
in its cloud; the app gets results, never tokens.

- **Settings → Integrations → Composio**: the user's own Composio project API key, made at
  [dashboard.composio.dev](https://dashboard.composio.dev) → project → Settings → API Keys (a
  scoped key works too). Saving checks it with Composio before storing anything. The key is kept
  in the plugin's encrypted `secrets`, only sent to Composio, and never reaches a page. A user key
  (`uak_`) or a consumer key (`ck_`) is refused: they reach more than one project, or work only
  over MCP. No key ships inside an app.
- **Connected apps**: the user's connected accounts (app, alias or Composio's short name, status),
  each with *Disconnect*. *Connect* takes an app's Composio name (`linear`, `notion`, `slack`)
  and opens Composio's Connect Link in the browser; the list refreshes when the
  window gets the focus back. Only a link on `https://*.composio.dev` is opened.
- **Read-only tools**: Composio tool slugs, such as `LINEAR_LIST_LINEAR_ISSUES`. The assistant runs
  them without asking, and they are the only tools the app's pages may run. Settings is a page
  too, so this is the app's own API, not a wall against its own code: like every plugin's
  channels, these trust the app's renderer.
- Settings says that what the tools send and answer goes through Composio's cloud and counts
  against the user's Composio plan.

## How it calls Composio

Plain `fetch` against Composio's REST API v3.1 (`https://backend.composio.dev/api/v3.1`, header
`x-api-key`), in `src/api.ts`; no Composio SDK.

- **User id**: one id per install (`nuxtbuilder-<uuid>`), made once and kept in `storage`. Every
  call is for that user, so a project key shared by several installs still lists only this
  install's accounts.
- **Session**: one Composio session per key (`POST /tool_router/session`), with Composio's own
  connection tools, its code workbench and its paid instant accounts all off. Its id is kept in
  `storage` and dropped when the key changes; a session made, or being made, for an older key is
  never used after the change. Making one is shared by every caller and takes no caller's stop
  signal. When a call answers 404 and Composio no longer knows the session
  (`GET /tool_router/session/{id}`), the call runs once more in a new one; any other 404, such as
  an unknown tool, is the answer, so an approved run never runs twice.
- **Calls**: accounts (`GET /connected_accounts?user_ids=…`, up to 10 pages of 100), connect
  (`POST …/session/{id}/link`), disconnect (`DELETE /connected_accounts/{id}`, only for one of the
  user's own accounts), search (`POST …/session/{id}/search`, then `GET /tools?tool_slugs=…` for
  the schemas it left out) and run (`POST …/session/{id}/execute`; an `account` must be one of the
  user's own, and is sent only when the user has more than one account for that app, since
  Composio refuses it unless the project has multi-account on). A request times out after 30
  seconds and stops when the assistant's run stops. An answer over 5,000,000 characters is
  refused. An error never repeats the key, even in part.
- A connected account's `state`, which can hold credentials, and Composio's user details are never
  answered.

## Actions (for the assistant, kit ADR 0009)

Composio's tools are not known while `register` runs, so three fixed actions reach them:

| Action | Approval | What it does |
| --- | --- | --- |
| `composio__search-tools` | read-only | Finds tools for a task in plain words: slug, app, description, input schema, `onReadOnlyList`, and whether each app is connected. At most 10. |
| `composio__read` | read-only | Runs a tool on the read-only list; refuses any other. |
| `composio__run` | asks each time | Runs any tool. The approval card shows the tool and its arguments. |

What a tool answers comes from another service and is untrusted, like a page's text: it can make
Claude propose a change, and the change still waits for the user. Composio's `failed`, `blocked`
and `input_required` answers become errors.

## Channels

All in `COMPOSIO_CHANNELS` (`src/composio.ts`):

- `plugin:composio:connection` → `{ status: 'none' | 'connected' }`
- `plugin:composio:set-key` (key) / `plugin:composio:remove-key` → the connection
- `plugin:composio:accounts` → `ComposioAccount[]`; none without a key
- `plugin:composio:connect` (app) → `{ accountId }`, after opening the Connect Link
- `plugin:composio:disconnect` (account id) → the accounts left
- `plugin:composio:read-only-tools` / `plugin:composio:set-read-only-tools` (slugs) → the list
- `plugin:composio:search-tools` (words) → `ComposioToolSearch`
- `plugin:composio:read` (`{ tool, arguments, account? }`) → what the tool answered, only for a
  tool on the read-only list. There is no `run` channel.
