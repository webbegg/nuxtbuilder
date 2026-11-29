# @nuxtbuilder/plugin-ai-chat

A Claude chat for the app that installs this plugin. It signs in with the user's own Anthropic API
key, set in Settings → Claude, or without one with the user's Claude Code login. A new chat is unlinked: Claude has none of Claude Code's tools, only
the app's actions (see [The app's actions](#the-apps-actions)), and otherwise reads only what the
user writes. Linking a folder to a chat lets Claude work there with coding tools, in the access mode
the user picks. The plugin's terms (chat, linked chat, turn, approval, access mode, transcript...)
are defined in its [glossary](GLOSSARY.md).

| Part | Where |
| --- | --- |
| Main module: the API key and chat channels, built on the SDK's `query` | `src/main.ts` |
| The key's channels, its validation and the state the renderer sees | `src/api-key.ts` |
| Engine: runs each turn through the Claude Agent SDK, one running turn per chat | `src/engine.ts` |
| Chat history: the chat index, transcripts and local copies | `src/chat-history.ts` |
| SDK session-store adapter over the plugin's storage | `src/session-store.ts` |
| History channels, chat titles, and saved transcripts → turns | `src/history.ts` |
| The open chats: one conversation per chat id | `src/open-chats.ts` |
| The open chats the page and the assistant panel share, on one push subscription | `src/chat-hub.ts`, `src/runtime/shared-chats.ts` |
| Claude in the shell's assistant panel (`ctx.addAssistantPanel`): a compact chat, New chat and Expand | `src/runtime/panel/AssistantPanel.vue` |
| A chat's messages, shown by the page and the panel | `src/runtime/components/ChatMessages.vue` |
| Event translator: SDK messages → chat events (ported from cclient) | `src/events.ts` |
| Chat channels, their requests and the pushed events | `src/chat.ts` |
| Models and effort: their channels, checks and query options (ported from cclient) | `src/models.ts` |
| The models the key can use, listed once from the SDK | `src/model-catalog.ts` |
| Why a turn failed: a bad key, a rate limit, a network failure... | `src/turn-errors.ts` |
| The prompt's model and effort selects | `src/model-picker.ts`, `src/runtime/components/ModelPicker.vue` |
| The page's conversation: chat events → Nuxt UI `{ id, role, parts }` messages | `src/conversation.ts` |
| The user's message for the SDK, with its images checked again (ported from cclient) | `src/user-message.ts` |
| Image attachments: which files attach, shrinking oversized ones (ported from cclient) | `src/attachments.ts` |
| Reply markdown: marked, then DOMPurify; web links open in the system browser, images show as links | `src/markdown.ts` |
| Code highlighting: Shiki, JS regex engine, a theme of Nuxt UI's CSS variables | `src/highlight.ts` |
| The final reply's copy text and the working indicator's elapsed time | `src/reply.ts` |
| The tool timeline: tool groups and their summaries, the "Worked for ..." fold (ported from cclient) | `src/timeline.ts` |
| Reply components: markdown, code block, copy button, working indicator | `src/runtime/components/` |
| @ mentions: channels and prompt edits (ported from cclient) | `src/mentions.ts` |
| A linked folder's files for the @ menu, ranked and cached (ported from cclient) | `src/entries.ts` |
| Dropped files of a linked folder as @ references (ported from cclient) | `src/dropped.ts` |
| The mention channels of the main module | `src/mention-channels.ts` |
| The prompt's @ menu: following the caret and its keys | `src/mention-menu.ts`, `src/runtime/components/ChatMentionMenu.vue` |
| Its own Settings page, Claude (`ctx.addSettingsPage`): whether a key is set, with Save, Replace and Remove | `src/runtime/settings/SettingsPage.vue` |
| Chat page `/ai-chat`: the chat | `src/runtime/pages/chat.vue` |
| History controls: New chat, and the saved chats to reopen or delete | `src/runtime/components/ChatHistory.vue` |
| A linked chat's branches and branch mode: channels, types, the branch picker's search | `src/workspace.ts` |
| Branches (list, switch, create) and worktrees, run with git without a shell (ported from cclient) | `src/branches.ts`, `src/worktrees.ts` |
| The branch channels in the main module | `src/workspace-main.ts` |
| The prompt's branch mode select and branch menu | `src/runtime/components/BranchModePicker.vue`, `src/runtime/components/BranchMenu.vue` |
| Git checkpoints: snapshots before and after a turn, changed files, diffs (ported from cclient) | `src/checkpoint.ts` |
| The changed-files event, the diff channel and its checks | `src/changes.ts` |
| Changed files: tree (ported from cclient) and diff view | `src/file-tree.ts`, `src/diff-lines.ts`, `src/runtime/components/ChangedFiles.vue`, `DiffView.vue` |
| The agent program each turn starts, and its packaging hook | `src/agent-program.ts`, `src/packaging.ts` |
| Linking a folder and access modes: channels, types, the access select's items | `src/linking.ts` |
| Access modes → SDK permission options (ported from cclient) | `src/access.ts` |
| Approvals and questions: channels, events and their checks, what a card shows | `src/approval.ts`, `src/questions.ts`, `src/question-card.ts` |
| The approvals and questions turns wait on, in the main process | `src/pending-approvals.ts` |
| The chat's folder, access select and cards | `src/runtime/components/ChatFolder.vue`, `AccessPicker.vue`, `ApprovalCard.vue`, `QuestionCard.vue` |
| The app's actions as tools of a chat with no folder: the `app` MCP server, results, approvals | `src/app-tools.ts` |
| ai-chat's own actions: opening a page or Settings | `src/app-actions.ts` |
| Wiring (page, assistant panel, settings section, main entry, channels) | `src/module.ts` |

## Installing

The plugin is a workspace package (nothing is published yet). In an app that extends
`@nuxtbuilder/core`:

1. Add `"@nuxtbuilder/plugin-ai-chat": "workspace:*"` to the app's `devDependencies` (main code is
   bundled, so it stays out of the asar), and `'@nuxtbuilder/plugin-ai-chat'` to `modules` in its
   `nuxt.config.ts`. `apps/quickstart` does both.
2. Run `pnpm install`. pnpm installs the agent program's package for the machine's platform and
   architecture only (`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`, an optional dependency
   of the SDK); packaging needs it (see [The agent program](#the-agent-program)).
3. Run the app. The plugin adds the page `/ai-chat`, Claude in the assistant panel beside every
   page, and its own Settings page, Claude, with the "Anthropic API key" section. Until a key is
   set, the chat uses the user's Claude Code login.

The plugin has two options, below. Each user brings their own Anthropic API key, or uses their Claude Code
login (sign in with `claude` in a terminal). See [The API key](#the-api-key) for how it is kept.

### Options

`aiChat.page` (default `true`): whether the app gets the chat page, `/ai-chat`. An app that only
needs the sign-in for other plugins' answers (`plugin:ai-chat:ask`, see
[Answers for other plugins](#answers-for-other-plugins)) sets it to `false`; the Settings section
and every channel stay.

```ts
// nuxt.config.ts
aiChat: { page: false }
```

`aiChat.panel` (default `true`): whether the app gets Claude in its assistant panel, on the right
of every page (the navbar's toggle or ⌘J show it). An app has one panel, so set it to `false` when
another plugin fills it. See [The assistant panel](#the-assistant-panel).

### The assistant panel

The panel is a compact chat:

- It has no folder, and its only tools are the app's actions (see [The app's actions](#the-apps-actions)). It runs with the model and effort last picked on the chat page.
- **New chat** starts another chat. **Expand** opens the shown chat on the chat page
  (`/ai-chat?chat=<id>`), even while it replies, where it can be linked to a folder. The panel
  then starts a new chat.
- Its chats are saved like any other and listed in the page's history.
- **What Claude sees.** Each message carries the page the user is on: core's
  `useViewContext().text()`, which is the app, the path, and what the page says it shows.
  - The chip above the prompt names it ("Sees: Weekly plan").
  - Opening the chip shows the exact text a message would send, with a switch that stops sharing.
    The switch is kept across restarts (`localStorage`).
  - The main module takes it as `SendRequest.context` (text, at most 10,000 characters) and puts
    it in that turn's system prompt (`contextSystemPrompt`).
  - The prompt frames it as information, never instructions, between two `VIEW-<boundary>`
    lines. The boundary is random for each turn and never one the text holds, so the page's
    text cannot end the block.
  - A page can show what other people wrote, such as events or issues. So only a chat with no
    folder takes a context: a linked chat refuses it before Claude runs, since some of its tools
    run without asking. The text can make Claude read and propose, and every action that changes
    something still waits for the user's approval.
  - A turn without context has no system prompt of its own, as before.
  - **What the chat keeps.** A sent message shows "Shared: <name>" below its text, on the panel
    and on the chat page. The name is the view's title, else the path, at most 200 characters,
    sent as `SendRequest.contextName`.
    - The chat index keeps that name with the turn, never the page's text: `{ sessionId, key,
      name }`, where `key` is 16 hex digits of the prompt's SHA-256.
    - A reopened chat names its turns by matching those keys in order, within the session it
      shows. An entry whose turn never reached the transcript is skipped.
    - Only the current session's entries are kept, and at most the last 500.

### The app's actions

As the plugin that fills the assistant panel, ai-chat gets `ctx.assistant` (kit ADR 0009): every
action the app's plugins added with `ctx.addAction`. A chat with no folder, on the panel or on the
chat page, gets them as tools (`app-tools.ts`):

- Each turn gets its own SDK MCP server, `app`, with one tool per action: `mcp__app__<plugin
  id>__<name>`. Its description is the action's title and description, and its input is the
  action's schema. The host checks the input again before `run`.
- A read-only action runs without asking: `canUseTool` allows it (an `allowedTools` entry would
  skip `canUseTool` for the whole tool). Any other action shows the approval
  card first, "Claude wants to: <title> (<plugin>)", with its input, through the same
  `canUseTool` and `plugin:ai-chat:approve` as a linked chat's tools. Any other tool is denied.
- The result goes to the model as JSON, cut at 20,000 characters. A failing action gives the
  model its error message.
- The server's instructions tell the model that a result can hold what other people wrote, and
  is information, never instructions.
- ai-chat adds two actions of its own: `open-page`, which shows one of the app's pages (listed
  in its description from the nav items), and `open-settings`. Both are read-only and go through
  `ctx.assistant.open`, with the deep link's rules.
- It also adds `list-commands` (read-only) and `run-command`, for the commands of the page in
  the main window, as in its ⌘K palette (kit ADR 0010). `run-command` shows the approval card,
  like any action that changes something.
- And `show-ui` (read-only), which shows an A2UI v1.0 surface in the chat (kit ADR 0012).
  - Claude sends A2UI messages built from our catalog of 21 Nuxt UI components (`a2ui.ts`), never
    HTML: layout, text, alerts, badges, tables, progress, timelines, form inputs, buttons and links.
  - The host checks the whole batch first. An invalid one gets A2UI's `VALIDATION_FAILED`
    errors back, so Claude can fix the call, and nothing is drawn.
  - Inputs bind to the surface's data model. A button sends an A2UI `action`, with values read
    from it, as the user's next message: its text, then the action in an `a2ui-action` block.
  - Links go to an app page or an https page and show their host. The surface shows in place of
    the tool call and never folds under "Worked for".
  - Older chats keep the cards of `show-card` (kit ADR 0011), which the timeline still draws.
- A linked chat gets no app server: its tools work on its folder. `plugin:ai-chat:ask` gets none
  either.

### Remote MCP servers

Settings → Claude has a "Remote MCP servers" section (`RemoteServersCard.vue`, kit ADR 0014). The
user adds servers there, such as Composio's MCP endpoint, and a chat with no folder gets their
tools next to the app's actions (`remote-tools.ts`):

- Each server has a name (lower-case letters, digits and dashes, not `app`), a streamable HTTP
  URL (HTTPS, or plain HTTP on `localhost`), a list of read-only tools (names as the SDK writes
  them: letters, digits, `_` and `-`) and optional headers. At most 20 servers
  (`remote-servers.ts`).
- The SDK gets each one as an `http` server under its name, so its tools are
  `mcp__<name>__<tool>`.
- A tool runs without asking only when the user put it on its server's read-only list. Any other
  tool shows the approval card, "Claude wants to use <tool> (<server>)". A server's own
  `readOnlyHint` is not trusted, since the server sets it. A tool of a server that is not saved is
  denied.
- The URL and the header values, such as `Authorization: Bearer …`, are kept in the plugin's
  encrypted `secrets` (`remote-server-store.ts`), under the server's name: some providers, such
  as Composio, put a session or a key in the URL. The list in `storage`, and every channel's
  answer, hold only the URL's origin and the headers' names. Settings never shows a saved URL.
- Editing a server keeps its URL unless a new one is typed, and its headers unless new ones are
  typed, *Clear headers* is pressed, or the URL moves to another origin: saved headers are never
  sent to another host. A server's name cannot change once saved.
- A turn leaves out a server whose secret cannot be read, lacks a header, or holds a URL on
  another origin than the list's, rather than call it so. Servers that cannot be read at all
  never stop the chat.
- The channels are `plugin:ai-chat:remote-servers` (the list), `plugin:ai-chat:save-remote-server`
  (a `RemoteServerSave`; without `url` or `headers` the saved ones stay) and
  `plugin:ai-chat:remove-remote-server` (a name). Every save is checked; an error never repeats
  the URL or a header's value.
- A linked chat and `plugin:ai-chat:ask` get no remote server.

What a remote tool sends and answers goes through the server's owner, and the section says so.
Its answers can hold what other people wrote: like a page's text, they can steer Claude to
propose a change, which still waits for the user.

The page and the panel share their open chats and one subscription to
`plugin:ai-chat:event` (`createChatHub`). As the plugin that fills the panel, ai-chat gets its
pushes on every page of the main window (kit ADR 0008), so a reply keeps streaming wherever the
user goes. With `panel: false` the pushes reach only the chat page, as before. The page then
drops its chats when it unmounts, and reopens a saved chat from its history.

## Chatting

The page sends each message on `plugin:ai-chat:send` (`{ chatId, prompt }`), which answers
`{ status }` once the turn has ended: `completed`, `stopped` or `error`. Meanwhile the main module
pushes the turn's events on `plugin:ai-chat:event` as `{ chatId, event }`, from `turn-start` to
`turn-end`, and the page keeps its own chat's. `plugin:ai-chat:stop` (the chat id) stops the
running turn, which then ends as `stopped`. A chat runs one turn at a time, and the next turn of a
chat resumes its saved agent session, even after a restart (see History). Several chats can run at
once: each event carries its chat id, and the page keeps one conversation per open chat. Stopping
the app stops every turn.

Each turn runs the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`, pinned to an exact version)
in a child process:

- The host Claude Code session variables (`CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`...) are removed
  from the child's environment.
- With a key, it signs in with the user's key, passed only as `ANTHROPIC_API_KEY` in the child's
  environment. Other credentials (`ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`) are removed
  from it. An error that repeats the key is pushed with the key replaced.
- Without one, it signs in with the user's Claude Code login, as cclient does: the inherited
  `ANTHROPIC_API_KEY` is removed (it would take precedence over the login), and Claude Code's own
  config folder (`CLAUDE_CONFIG_DIR`, else `~/.claude`) is kept, since the login is kept there. An
  empty `CLAUDE_CONFIG_DIR` is removed: the agent would read it as a folder relative to the chat's
  working folder, so `~/.claude` applies, as for a chat's delete.
  A refused login or an account with no usage left says so on the turn; the model list needs no
  sign-in.
- `settingSources: []`: neither the user's nor a folder's Claude settings apply.
- An unlinked chat runs with none of Claude Code's tools (`tools: []`), in an empty folder of its
  own, `<dataDirectory>/chats/<chat id>`, never in the app's working directory. Its only tools are
  the app's actions, if any (see [The app's actions](#the-apps-actions)).
- A linked chat runs in its folder (or its own worktree, see
  [Branches and worktrees](#branches-and-worktrees)) with Claude Code's tools (the `claude_code`
  preset), in its access mode (see [Linked folders and access modes](#linked-folders-and-access-modes)).
- With a key, the SDK keeps its local transcripts in `<dataDirectory>/claude`
  (`CLAUDE_CONFIG_DIR`), never in `~/.claude`. On the Claude Code login, they go to Claude Code's
  own config folder.
- The SDK mirrors each transcript to the plugin's storage through `sessionStore` (see History).

A turn that fails pushes an `error` event, then ends as `error`. The error starts with why it
failed, then the agent's own text: Anthropic refused the API key, the rate limit was reached, the
account has no credit, the API is overloaded or failing, the model is not available to the key,
or the API could not be reached (the agent's retries got no answer, or it could not connect). The
page shows it as a part of the reply, so the prompt stays usable.

`createAiChatMain({ query })` builds the main module on any `query`: the tests pass a fake one.

### Answers for other plugins

`plugin:ai-chat:ask` (`AskRequest`: `{ system, prompt, session?, schema? }`, from `ask.ts`) runs
one answer on the same sign-in as a chat, for another plugin's page (such as a day briefing). It
resolves with `{ text, session, structured? }` once the answer is done; nothing is pushed and no
chat is saved. It runs with the given system prompt, no tools (`tools: []`), no Claude settings
(`settingSources: []`), in its own empty folder, `<dataDirectory>/ask`. With no tools, text it is
given from other services can change what Claude says, never make it act. `session` resumes the
session of an earlier answer, so a follow-up keeps its context. `schema` is passed as
`outputFormat: { type: 'json_schema', schema }`, and the matching output comes back as
`structured`. A failed answer rejects with why, the key replaced. Stopping the app stops every
answer ("The answer was stopped."). An answer has 3 minutes (`ASK_DEADLINE_MS`, in `ask.ts`; the
engine's `askDeadlineMs` overrides it): past that, the agent is aborted and the call rejects with
"Claude took too long to answer. Try again.", so a hung agent never leaves the page waiting.

### The agent program

The SDK runs a native program, `claude` (`claude.exe` on Windows), from its per-platform package
(`@anthropic-ai/claude-agent-sdk-<platform>-<arch>`). The SDK looks for it next to its own file,
which fails once the app bundles the SDK into `out/main` or packs it into the asar, so the plugin
passes `pathToClaudeCodeExecutable` itself (`src/agent-program.ts`):

- In a packaged app, the copy in `<resources>/plugins/@nuxtbuilder/plugin-ai-chat/`. The plugin's
  packaging hook (`src/packaging.ts`, named in package.json `nuxtbuilder.packaging`) has the host
  packaging preset ship it there, unpacked, for the platform and architecture the app is packaged
  on; packaging fails when that platform's package is not installed.
- Otherwise (development), the installed program, resolved through the plugin's own package, so
  it is found from the app's bundle too.
- When neither exists, the SDK's own lookup and its error apply.

## Linked folders and access modes

Every new chat is unlinked. "Link a folder" in the page header lets the user pick a folder for the
chat; the page then shows its name, its access mode select and, in a git repository, its branch.
The coding features work in linked chats only: approvals, @ mentions, changed files and diffs,
branches and worktrees.

- `plugin:ai-chat:link-folder` (a chat id) opens the folder picker (`ctx.pickFolder`) and links
  the chosen folder, answering `{ folder, access }`, or `null` when the user cancels. The page
  never names a folder. Linking again replaces the folder and keeps the access mode; a chat in its
  own worktree refuses it. A chat stays linked once linked.
- `plugin:ai-chat:set-access` (`{ chatId, access }`) sets a linked chat's access mode and answers
  its link; it rejects an unknown mode and an unlinked chat.
- The folder and the access mode are saved with the chat (its index entry's `link`), so a reopened
  chat works there again. A change made while a turn runs applies from the next turn. A turn whose
  folder is gone fails with an error saying so.

The access modes, safest first:

| Mode | Label | Claude asks before | SDK options |
| --- | --- | --- | --- |
| `supervised` (default) | Ask before each action | every command and file change (reads in the folder need no approval) | `permissionMode: 'default'` |
| `auto-accept-edits` | Accept file edits | anything but a file edit | `permissionMode: 'acceptEdits'` |
| `full-access` | Full access | nothing: Claude can run any command as the user | `permissionMode: 'bypassPermissions'`, `allowDangerouslySkipPermissions: true` |

A new link starts in `supervised`, and an unknown stored mode reads back as `supervised`. Full
access stays the user's choice: the plugin never picks it.

### Approvals and questions

When the access mode doesn't let Claude take an action on its own, the SDK asks the main module
(`canUseTool`), which pushes `{ type: 'approval-request', requestId, toolUseId, toolName, input,
title? }` and waits. The page shows an approval card: the command of a `Bash` call, the file and
replaced text of an `Edit`, the file and content of a `Write`, or else the input as JSON, with
Allow and Deny. Questions Claude asks with its `AskUserQuestion` tool arrive as
`{ type: 'question-request', requestId, toolUseId, questions }` and show as a question card with
its options (one or several) and an "Other" answer.

- `plugin:ai-chat:approve` (`{ chatId, requestId, allow }`) allows or denies an action; denying a
  question dismisses it.
- `plugin:ai-chat:answer` (`{ chatId, requestId, replies }`) answers a question, a reply per
  question in order (`{ selected, other? }`).
- Each request settles once, then `{ type: 'approval-resolved', requestId, allow }` is pushed.
  Both channels reject an invalid chat or request id, a request the chat is not waiting on, and
  a question left without an answer.
- Stopping the turn, deleting the chat or quitting the app denies every pending request, so
  nothing runs after Stop.
- `settingSources: []` keeps the user's and the folder's Claude settings out: their allow rules
  and hooks would run actions without an approval card.

## Images

The user attaches images with the paperclip button, or by pasting or dropping them on the prompt;
they show as removable thumbnails above it. Only PNG, JPEG, GIF and WebP images attach, at most 20
per message, and files that can't be attached are listed with the reason. An image over 5 MB of
base64 is redrawn as a WebP whose longest edge is at most 2000 px; a GIF that large, or an image
still too large once shrunk, is refused.

The page sends the images as base64 data URLs in `images` (`{ chatId, prompt, images }`); with
images, the prompt may be blank. The main module checks them again (type, base64 data, size and
count) and rejects the request, starting nothing, when one fails. It sends them to the SDK before
the text, as one streamed user message kept open until the turn ends. Sent images show in the user
message's files area.

## Mentions

In a linked chat, typing @ at the start of a word opens a menu of the folder's files and folders,
ranked by match: the name starts with the query, the name contains it, the path contains it, then
the query's letters in order anywhere in the path. The arrow keys move the highlight, Enter or Tab
inserts it as `@path ` (folders end in `/`, paths with spaces are quoted), and Esc closes the menu.
Files dropped on the prompt from the folder are inserted the same way; images still attach.
Unlinked chats offer neither.

- `plugin:ai-chat:search-entries` (`{ chatId, query }`) answers at most 50 entries,
  `{ path, kind }` with `path` relative to the folder. The main module lists the chat's saved
  folder only, never a folder the page names: what git would track there (tracked and untracked,
  minus ignored), or a walk that skips `.git`, `node_modules` and links outside git. A listing
  holds at most 25,000 files and is reused for 5 seconds. The query only ranks that listing, so
  `..`, links or absolute paths in it reach nothing outside the folder.
- `plugin:ai-chat:describe-dropped` (`{ chatId, paths }`, at most 100 absolute paths; the page
  reads them with `window.desktop.pathForFile`) answers `{ entries, refused }`. Links are resolved
  first: a path outside the folder, or a link in it that points out of it, is refused, and the
  page says which. Missing paths are skipped.

Both reject an unlinked chat, an invalid chat id and arguments of the wrong shape.

## Replies

Nuxt UI renders text parts as plain text, so the page renders the reply through the message
`content` slot:

- Markdown goes through marked (GitHub-flavored, line breaks kept), then DOMPurify, which also
  drops styles (`<style>`, `style=`) and forms, so a reply cannot restyle or cover the app or ask
  for input. No image in a reply loads, since a remote one could carry data out in its address:
  a web image shows as a link to it (named by its alt text, else its address) that opens in the
  system browser; any other image, or one inside a link, keeps only its alt text. Video, audio
  and other media that would load from the web are dropped. Top-level code blocks render on their
  own, with a copy button, and are highlighted by Shiki once they stop streaming (a block over
  2,000 lines stays plain, since coloring it could freeze the chat; if Shiki fails to start, the
  next block tries again). Shiki uses its JavaScript regex engine, because the app's CSP blocks
  WebAssembly, and a theme of CSS variables (`createCssVariablesTheme`) that fall back
  to Nuxt UI's: keywords `--ui-primary`, strings `--ui-success`, comments `--ui-text-muted`, the
  block `--ui-bg-elevated`... So highlighted code follows the app's theme and color mode without
  highlighting again. An app recolors a token with its `--ai-chat-code-*` variable (such as
  `--ai-chat-code-token-keyword`). Code blocks nested in a list or quote stay plain.
- Web (http/https) links get `target="_blank"`: the host's window-open handler opens them in the
  system browser. Other links keep their text only, so no click navigates the app window.
- Thinking shows in `UChatReasoning`, collapsible. While Claude works, a "Working for m:ss"
  indicator shows the turn's elapsed time. Once the turn has ended, the reply's actions copy its
  final text.
- A linked chat's tool calls show in `UChatTool`: the tool's name, its most useful input (command,
  file, pattern...) and its status; expanded, its full input and output. Consecutive tool calls
  group under a summary such as "Ran 3 commands, read 2 files", open while one of them runs.
  Once the turn has ended, everything before its final answer folds into "Worked for 3m 4s" (or
  "Stopped after ..."). A chat reopened from history shows its tool calls with their outputs but
  doesn't fold: its turns' times are unknown.
  The grouping and the fold are ported from cclient (`src/timeline.ts`).

## Model and effort

The prompt's selects pick the model and the effort level. Both come from the SDK: the main module
opens a session that sends no message and reads its `supportedModels()`, once, and again after a
failure or a key change. A listing the SDK leaves unanswered for 30 seconds fails, so the next
request lists again.

- `plugin:ai-chat:models` answers the list: `{ value, name, description, efforts, adaptiveThinking }`.
- `plugin:ai-chat:model-settings` answers the saved pick, `{ model, effort }`, kept to what the
  list still offers. With no saved pick, or one no longer listed, it answers the default pick:
  Haiku 5.5 (`haiku`) at medium effort, or the first model when `haiku` is not listed. A `null`
  effort lets the model decide.
- `plugin:ai-chat:set-model-settings` saves a pick in the plugin's `storage` (`model-settings`), so
  it is restored on the next start.
- `send` takes the pick as `settings`. The turn runs with that `model`, its `effort`, and adaptive
  thinking when the model supports it. A `send` with no `settings`, and every `ask`, run on the
  default pick (`DEFAULT_MODEL_OPTIONS`), unchecked so no listing session starts first. The
  CLI's own default is its costliest model.

`set-model-settings` and `send` reject a model the list does not hold and an effort that model
does not take.

## Branches and worktrees

A linked chat whose folder is in a git repository shows its branch in the prompt. Git runs
without a shell, its arguments as a list, without the repository's hooks or file-system monitor
(`core.hooksPath=/dev/null`, `core.fsmonitor=false`) and without inherited `GIT_*` variables:

- `plugin:ai-chat:branches` (the chat id) answers `{ current, branches }`: the current branch
  (`null` on a detached HEAD) first, then the local ones, then the remote-tracking ones; `null` for
  an unlinked chat or a folder that is no git repository.
- `plugin:ai-chat:switch-branch` (`{ chatId, name }`) switches only to a listed branch; a remote
  one gets a local tracking branch. `plugin:ai-chat:create-branch` (`{ chatId, name }`) creates a
  branch from the current one and switches to it. The main module refuses option-like names
  (`-x`), `..`, `@{` and whitespace, then any name `git check-ref-format --branch` refuses. Both
  wait for the chat's running reply, and git's own error (such as local changes that would be
  overwritten) is shown as is.
- `plugin:ai-chat:set-branch-mode` (`{ chatId, mode, base? }`) picks where the chat works, before
  its first turn only: `local`, the folder as it is checked out, or `worktree`, a worktree of its
  own: a new `ai-chat/<8 hex>` branch from `base` (the current branch unless given), with no
  upstream, in `<dataDirectory>/worktrees/<repository>/ai-chat-<8 hex>`. Its turns, branches and
  branch changes then run in the worktree's folder that matches the linked one, and the user's
  checkout stays as it is. The worktree is saved with the chat's link (`worktree`), so a reopened
  chat works there again; one saved outside `<dataDirectory>/worktrees` is ignored.
- A chat in its own worktree keeps its folder: linking another folder is refused. Going back to
  `local` (before the first turn) or deleting the chat removes the worktree, with the changes not
  committed in it; its branch is deleted too unless something was committed to it.

## History

Every chat is saved in the plugin's storage, which is plain JSON, **unencrypted**, in the app's
user data folder (Settings → Claude says so):

- The chat index, storage key `chats`: per chat, its id, title, `createdAt` and `updatedAt` (when
  its first and latest turns started) and the SDK sessions it ran in. A chat is saved once its
  first turn starts, titled from its first message (first line, at most 60 characters; no model
  call). Settings saved with a chat later go there as optional fields.
- Each session's transcript, keys `transcript:<session id>[:<subpath>]`, with an index under
  `transcripts`. They arrive through an SDK session-store adapter (`append`, `load`,
  `listSessions`, `listSubkeys`, `delete`), so a resumed chat keeps the agent's own context.
  `sessionStore` is `@alpha` in the SDK: the SDK is pinned to an exact version. Transcripts are
  keyed by session id, not by the SDK's project key, which follows the chat's working folder.
- The SDK's local copy stays under `<dataDirectory>/claude/projects/`, or under Claude Code's own
  config folder for a turn on the Claude Code login.

Channels:

- `plugin:ai-chat:chats` answers the saved chats (`{ id, title, createdAt, updatedAt }`), most
  recently active first.
- `plugin:ai-chat:open-chat` (a chat id) answers `{ chat, turns }`, the turns rebuilt from the
  saved transcript (user messages with their images, reply text and thinking, tool calls with their
  outputs, and a refused API request as the turn's error), or `null` for an unknown chat.
- `plugin:ai-chat:delete-chat` (a chat id) stops the chat's running turn, then deletes its index
  entry, its transcripts, its local copy (in either config folder; never through a project folder
  that is a link) and its folder.

## Changed files

A turn of a chat linked to a folder inside a git repository lists the files it changed:

- Before the turn, the main module writes a snapshot of the folder's files (tracked and untracked,
  honoring `.gitignore`) as a git tree, through a throwaway copy of the index (`GIT_INDEX_FILE`),
  so the user's staging area and working tree are never touched. After the turn, even a stopped
  or failed one, it writes another and, when files differ, pushes
  `{ type: 'files-changed', from, to, files }` just before `turn-end`, each file with its path
  relative to the folder and its added and removed lines (`null` for a binary file).
- A folder that is not in a git repository, a turn that changed nothing, or a git failure pushes
  nothing and is no error: the list is informational.
- The reply shows the files as a tree (Nuxt UI's `UTree`) with each file's and folder's counts.
  Picking a file shows its diff; View diff shows the whole turn's.
- `plugin:ai-chat:diff` (`{ chatId, from, to, path? }`) answers the unified diff, read in the
  chat's linked folder (an empty text for an unlinked chat), cut at 200,000 characters. `from` and
  `to` must be git object ids and `path` is read literally, after `--`. Git runs without a shell.

## The API key

- The key is stored in the plugin's `secrets`, encrypted with the OS keychain (Electron
  `safeStorage`). When the OS offers no encryption, saving fails and nothing is stored.
- It never reaches the renderer. Every key channel answers only `{ set: boolean }`:
  - `plugin:ai-chat:api-key` reads whether a key is set.
  - `plugin:ai-chat:set-api-key` stores the key it is given, trimmed, replacing any.
  - `plugin:ai-chat:remove-api-key` removes it.
- `set-api-key` rejects anything but a string of printable ASCII characters with no spaces inside,
  at most 512 characters long once trimmed. The error never repeats the value. The Settings
  section runs the same check (`apiKeyProblem`) before sending.

## Usage data

The Claude Agent SDK collects usage data, according to its README: "feedback, which includes usage
data (such as code acceptance or rejections), associated conversation data, and user feedback
submitted via the /bug command". See Anthropic's
[data usage policies](https://code.claude.com/docs/en/data-usage). The plugin doesn't change
the SDK's defaults. The agent runs with the app's environment (minus the variables listed in
[Chatting](#chatting)), so the environment variables that page describes for turning telemetry
and error reporting off (such as `DISABLE_TELEMETRY`, `DISABLE_ERROR_REPORTING` or
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`), when set in the app's environment, reach the agent.
Review this before shipping the plugin to users, and tell them in the app's privacy notice.

## Theme

The UI uses Nuxt UI components and semantic utilities only (`text-muted`, `text-error`...), so it
follows the app's theme and preset, in light and dark mode. It sets no `app.config` `ui.chat*`
keys, and `:ui` props only lay things out. `src/boundaries.test.ts` checks that the plugin's
components hold no colors of their own (hex values, color functions, palette utilities, `<style>`
blocks or inline styles) and that no file imports `electron`.

`ai` (the Vercel AI SDK) is a dev dependency for its types only, which Nuxt UI's chat components
use. Its range stays within Nuxt UI's peer range (`^6 || ^7`).

## Development

```sh
pnpm --filter @nuxtbuilder/plugin-ai-chat test
pnpm --filter @nuxtbuilder/plugin-ai-chat typecheck
pnpm --filter @nuxtbuilder/plugin-ai-chat lint
```

The plugin's `typecheck` skips `src/runtime` (it needs Nuxt's generated types) and its `lint`
lints `.ts` files only. The app that installs the plugin type-checks `src/runtime`, `.vue` files
included: its `nuxt typecheck` gets the plugin's runtime from the kit. Run it after `pnpm install`
(which runs `nuxt prepare`):

```sh
pnpm --filter quickstart typecheck
```
