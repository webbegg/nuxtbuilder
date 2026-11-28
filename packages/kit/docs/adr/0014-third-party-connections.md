# 14. Third-party connections: remote MCP servers, then a Composio plugin

Date: 2026-11-28. Status: accepted.

## Context

Apps on this framework reach other services through plugins we write by hand: google-calendar,
github, jira. Each one is a package with its own sign-in and its own actions. A personal assistant
such as `nudge` wants many optional sources (Linear, Notion, Todoist, Slack, and more), and writing
a plugin for each one does not scale.

The user chose to offer third-party connections through Composio. Composio connects about 1,500
apps. It runs the OAuth flow, stores the tokens encrypted, refreshes them, and runs each tool call
in its cloud. The app gets results, never tokens. It also serves its tools over MCP. Its docs
(checked 2026-11-28) say:

- A **project API key** can run tools for every user connected to that project.
- A **user API key** belongs to one Composio user and reaches only that user's projects.
- The free plan has 10,000 tool calls a month; then each call costs about $0.005.
- Composio says it does not store the inputs or outputs of tool calls.

This framework ships desktop apps. Anything inside the app can be read by whoever installs it.
The agent's rule is that it asks the user before each change (ADR 0009), and that text from
outside can steer it to read and to propose, never to change.

## Decision

- **The kit and core stay vendor-free.** Composio lives in an optional plugin. No Composio type or
  dependency enters `@nuxtbuilder/kit`, `@nuxtbuilder/core` or `@nuxtbuilder/electron`. A general
  "connection source" API in the kit waits until a second provider needs it.
- **Each user brings their own Composio key.** No Composio project key ships inside an app, as it
  would reach every user's accounts. The user pastes their own key in Settings, as they do with
  their Anthropic key. It is kept with `ctx.secrets` and never reaches a page. It is a project API
  key from the user's own Composio project, ideally scoped. A user key (`uak_`) is refused, since
  it reaches every project its owner can (the user chose this on 2026-11-28).
- **Step 1: ai-chat connects to remote MCP servers.** Settings gets a list of servers, each with a
  name and an HTTP URL, and optional headers. The URL and the header values are kept as secrets,
  since some providers, such as Composio, put a session or a key in the URL; Settings sees only
  the URL's origin and the headers' names (decided 2026-11-28, after review). ai-chat passes them
  to the SDK's `mcpServers` (`type: 'http'`) next to its `app` server, in chats that are not linked
  to a folder. This works for Composio's MCP endpoint and for any other MCP provider, with no new
  dependency.
  - A server's name follows the channel name rule and may not be `app`.
  - Saved headers are sent only to the origin they were typed for: a URL moved to another host
    drops them.
  - Every tool of a remote server goes through `canUseTool` and asks for approval. A server's own
    `readOnlyHint` is not trusted, since the server sets it. A tool runs without a card only when
    the user put it on that server's read-only list in Settings.
  - Linked chats and `plugin:ai-chat:ask` get no remote servers.
- **Step 2: a `plugins/composio` plugin.** It is for what step 1 cannot do: the app's own pages
  and plugins reading Composio data, such as nudge importing Linear issues.
  - Its Settings section takes the user's key, lists the connected accounts, and connects a new one
    by opening Composio's Connect Link in the browser.
  - It adds fixed actions, since actions are added only while `register` runs (ADR 0009) and
    Composio's tools are not known then. `composio__search-tools` (read-only) finds tools.
    `composio__run` runs one tool, so it always asks for approval, and the card shows the tool and
    its input. `composio__read` (read-only) runs only the tools on the user's read-only list and
    refuses the others.
  - Its channels give the app's pages the same calls, under the same read-only list, and no
    `run`. Settings, which sets the list, is a page too: the channels trust the app's own
    renderer, as every plugin's channels do.
  - It uses one stable user id, made once and kept in the plugin's storage.
  - It calls Composio's REST API (v3.1) with plain `fetch`, in one Composio session per key, with
    Composio's own connection tools, code workbench and paid instant accounts turned off. The REST
    API covers every call the plugin makes, so it needs no SDK (decided while building step 2).
- **Our own connectors stay.** Google Calendar and GitHub keep their plugins: no third party, no
  per-call cost, and their cached data still shows offline.

## Consequences

- An app gets many services without a plugin per service, and the approval rule holds for all of
  them.
- Data from a Composio connection goes through Composio's cloud. Settings says so next to each
  such connection, and the connections are off until the user adds them.
- Text that comes back from a remote tool is untrusted, like a page's text (ADR 0007). It can make
  Claude propose a change, and the change still waits for the user.
- The user needs a Composio account and pays its plan. That is one more setup step, the same kind
  as the Anthropic key.
- Composio sources need the network. A failed call shows as a failed tool call in the chat.
- `plugins/composio` adds no dependency: no `@composio/core`. It follows Composio's REST API
  instead, so a change there is ours to follow.
- Untested before step 2: whether Composio's Gmail connection avoids Google's yearly security
  review for apps that read mail. Until that is known, mail stays out of scope.
