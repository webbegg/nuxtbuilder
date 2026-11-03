# @nuxtbuilder/plugin-ai-chat

A Claude chat for the app that installs this plugin. It signs in with the user's own Anthropic API
key, set in Settings → General.

| Part | Where |
| --- | --- |
| Main module: the API key channels | `src/main.ts` |
| The key's channels, its validation and the state the renderer sees | `src/api-key.ts` |
| Settings → General section: whether a key is set, with Save, Replace and Remove | `src/runtime/settings/GeneralSection.vue` |
| Chat page `/ai-chat`: asks for a key and links to Settings when none is set | `src/runtime/pages/chat.vue` |
| Wiring (page, settings section, main entry, channels) | `src/module.ts` |

## The API key

- The key is stored in the plugin's `secrets`, encrypted with the OS keychain (Electron
  `safeStorage`). When the OS offers no encryption, saving fails and nothing is stored.
- It never reaches the renderer. Every channel answers only `{ set: boolean }`:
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
