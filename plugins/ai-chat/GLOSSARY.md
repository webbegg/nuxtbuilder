# AI chat

A Claude agent chat inside a NuxtBuilder app, signed in with the user's own Anthropic API key or their
Claude Code login. Framework
terms (plugin, channel, push channel, plugin data directory, folder picker) are defined in the
[kit glossary](../../packages/kit/GLOSSARY.md). How it works lives in the [README](README.md).

## Language

### Chats

**Chat**:
One conversation between the user and Claude, saved on the device under its own id and title, and
resumable later with the agent's own context.
_Avoid_: Conversation (the page's rendering of a chat), thread, session (the agent's own record)

**Unlinked chat**:
A chat with no folder: Claude has none of Claude Code's tools. It reads what the user writes and
uses the app's actions, which ask for an approval before changing anything. Every new chat starts
unlinked.
_Avoid_: Plain chat, sandboxed chat

**Linked chat**:
A chat the user has linked to a folder of their own, where Claude works with coding tools under
the chat's access mode.
_Avoid_: Project chat, workspace chat, coding chat

**Linked folder**:
The folder a linked chat works in, chosen by the user with the folder picker.
_Avoid_: Workspace, project folder, cwd

**Claude Code login**:
The user's own sign-in to Claude Code (`claude` in a terminal), which a chat uses when no API key
is set.
_Avoid_: Subscription, OAuth token

**Turn**:
One message from the user and everything Claude does in answer to it, until it completes, is
stopped or fails. A chat runs one turn at a time.
_Avoid_: Run, request, exchange

**Answer**:
One prompt another plugin asks Claude, under its own system prompt and with no tools, outside
any chat; a follow-up answer can resume its session.
_Avoid_: Completion, one-shot chat, turn (a chat's)

**Transcript**:
The saved record of a chat's agent sessions, from which a chat is reopened and resumed.
_Avoid_: Log, history (the list of saved chats)

### Control

**Access mode**:
How much Claude may do in a linked chat's folder without asking: ask before each action (the
default), accept file edits, or full access.
_Avoid_: Permission mode (the SDK's setting), trust level

**Approval**:
The user's allow or deny of one action Claude wants to take in a linked chat that its access mode
doesn't let it take on its own. Stopping a turn denies every pending approval.
_Avoid_: Permission prompt, confirmation

**Remote server**:
An MCP server the user added in Settings → Claude, reached over HTTP, such as Composio's. A chat
with no folder can use its tools; each one asks first unless the user listed it as read-only.
_Avoid_: Connector, integration (the app's own plugins), MCP config

**Question**:
A choice Claude puts to the user during a turn, answered or dismissed on a card like an approval.
_Avoid_: Prompt (what the user writes), poll

**Surface**:
What Claude shows in the chat with `show-ui`: A2UI components from our Nuxt UI catalog, with a
data model the inputs write to. Its buttons send an action as the user's message; they never
change anything themselves.
_Avoid_: Widget, generative UI (agent-native's HTML), approval card (an approval)

**Card**:
What older chats show from `show-card`, the catalog before surfaces.
_Avoid_: Surface (the current one)

### Changes

**Changed files**:
The files of a linked folder that a turn changed, each with its added and removed lines and its
diff.
_Avoid_: Modified files, edits

**Branch mode**:
Where a linked chat's turns run in a git repository: the user's current checkout, or a new
worktree of the chat's own.
_Avoid_: Isolation mode, checkout mode
