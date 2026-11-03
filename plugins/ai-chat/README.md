# @nuxtbuilder/plugin-ai-chat

A Claude chat for the app that installs this plugin. It signs in with the user's own Anthropic API
key, set in Settings → General.

| Part | Where |
| --- | --- |
| Main module: the API key and chat channels, built on the SDK's `query` | `src/main.ts` |
| The key's channels, its validation and the state the renderer sees | `src/api-key.ts` |
| Engine: runs each turn through the Claude Agent SDK, one running turn per chat | `src/engine.ts` |
| Event translator: SDK messages → chat events (ported from cclient) | `src/events.ts` |
| Chat channels, their requests and the pushed events | `src/chat.ts` |
| Models and effort: their channels, checks and query options (ported from cclient) | `src/models.ts` |
| The models the key can use, listed once from the SDK | `src/model-catalog.ts` |
| Why a turn failed: a bad key, a rate limit, a network failure... | `src/turn-errors.ts` |
| The prompt's model and effort selects | `src/model-picker.ts`, `src/runtime/components/ModelPicker.vue` |
| The page's conversation: chat events → Nuxt UI `{ id, role, parts }` messages | `src/conversation.ts` |
| The user's message for the SDK, with its images checked again (ported from cclient) | `src/user-message.ts` |
| Image attachments: which files attach, shrinking oversized ones (ported from cclient) | `src/attachments.ts` |
| Reply markdown: marked, then DOMPurify; web links open in the system browser | `src/markdown.ts` |
| Code highlighting: Shiki, JS regex engine, a light and dark theme pair | `src/highlight.ts` |
| The final reply's copy text and the working indicator's elapsed time | `src/reply.ts` |
| Reply components: markdown, code block, copy button, working indicator | `src/runtime/components/` |
| Settings → General section: whether a key is set, with Save, Replace and Remove | `src/runtime/settings/GeneralSection.vue` |
| Chat page `/ai-chat`: the chat, or a link to Settings when no key is set | `src/runtime/pages/chat.vue` |
| The agent program each turn starts, and its packaging hook | `src/agent-program.ts`, `src/packaging.ts` |
| Wiring (page, settings section, main entry, channels) | `src/module.ts` |

## Chatting

The page sends each message on `plugin:ai-chat:send` (`{ chatId, prompt }`), which answers
`{ status }` once the turn has ended: `completed`, `stopped` or `error`. Meanwhile the main module
pushes the turn's events on `plugin:ai-chat:event` as `{ chatId, event }`, from `turn-start` to
`turn-end`, and the page keeps its own chat's. `plugin:ai-chat:stop` (the chat id) stops the
running turn, which then ends as `stopped`. A chat runs one turn at a time, and the next turn of a
chat resumes its agent session while the app runs. Stopping the app stops every turn.

Each turn runs the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`, pinned to an exact version)
in a child process:

- It signs in with the user's key, passed only as `ANTHROPIC_API_KEY` in the child's environment.
  The host Claude Code session variables (`CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`...) and other
  credentials (`ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`) are removed from it. An error
  that repeats the key is pushed with the key replaced.
- `settingSources: []`: neither the user's nor a folder's Claude settings apply.
- A chat is unlinked: it runs with no tools (`tools: []`), in an empty folder of its own,
  `<dataDirectory>/chats/<chat id>`, never in the app's working directory.
- The SDK keeps its local transcripts in `<dataDirectory>/claude` (`CLAUDE_CONFIG_DIR`), never in
  `~/.claude`.

A turn that fails pushes an `error` event, then ends as `error`. The error starts with why it
failed, then the agent's own text: Anthropic refused the API key, the rate limit was reached, the
account has no credit, the API is overloaded or failing, the model is not available to the key,
or the API could not be reached (the agent's retries got no answer, or it could not connect). The
page shows it as a part of the reply, so the prompt stays usable.

`createAiChatMain({ query })` builds the main module on any `query`: the tests pass a fake one.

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

## Replies

Nuxt UI renders text parts as plain text, so the page renders the reply through the message
`content` slot:

- Markdown goes through marked (GitHub-flavored, line breaks kept), then DOMPurify. Top-level code
  blocks render on their own, with a copy button, and are highlighted by Shiki once they stop
  streaming. Shiki uses its JavaScript regex engine, because the app's CSP blocks WebAssembly, and
  the `github-light-default` / `github-dark-default` pair picked by the color mode: switching the
  appearance highlights the blocks again. Code blocks nested in a list or quote stay plain.
- Web (http/https) links get `target="_blank"`: the host's window-open handler opens them in the
  system browser. Other links keep their text only, so no click navigates the app window.
- Thinking shows in `UChatReasoning`, collapsible. While Claude works, a "Working for m:ss"
  indicator shows the turn's elapsed time. Once the turn has ended, the reply's actions copy its
  final text.

## Model and effort

The prompt's selects pick the model and the effort level. Both come from the SDK: the main module
opens a session that sends no message and reads its `supportedModels()`, once, and again after a
failure or a key change.

- `plugin:ai-chat:models` answers the list: `{ value, name, description, efforts, adaptiveThinking }`.
- `plugin:ai-chat:model-settings` answers the saved pick, `{ model, effort }`, kept to what the
  list still offers (the first model otherwise). A `null` effort lets the model decide.
- `plugin:ai-chat:set-model-settings` saves a pick in the plugin's `storage` (`model-settings`), so
  it is restored on the next start.
- `send` takes the pick as `settings`. The turn runs with that `model`, its `effort`, and adaptive
  thinking when the model supports it.

`set-model-settings` and `send` reject a model the list does not hold and an effort that model
does not take.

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

## Theme

The UI uses Nuxt UI components and semantic utilities only (`text-muted`, `text-error`...), so it
follows the app's theme and preset. `src/boundaries.test.ts` checks that the plugin's components
hold no colors of their own and that no file imports `electron`.

`ai` (the Vercel AI SDK) is a dev dependency for its types only, which Nuxt UI's chat components
use. Its range stays within Nuxt UI's peer range (`^6 || ^7`).

## Development

```sh
pnpm --filter @nuxtbuilder/plugin-ai-chat test
pnpm --filter @nuxtbuilder/plugin-ai-chat typecheck
pnpm --filter @nuxtbuilder/plugin-ai-chat lint
```
