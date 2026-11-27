# 12. Claude builds A2UI surfaces in the chat

Date: 2026-11-26. Status: accepted. Supersedes the `show-card` catalog of ADR 0011.

## Context

ADR 0011 let Claude show cards made of a few blocks. They have no forms, and a button can only
send its own label. A2UI v1.0 (stable, Apache-2.0) is the open standard for this: the agent sends
declarative JSON (a flat list of components from a catalog the client trusts, plus a data model),
and the client draws it with its own components. Inputs bind to the data model; a button sends an
`action` with values taken from it.

There is no Vue renderer. The official TypeScript core (`@a2ui/web_core`) is 11 MB, pre-1.0, and
uses zod 3 and Preact signals. Nuxt UI has over 100 components, and every prop the model controls
is attack surface, so exposing all of them is out.

## Decision

- **A `show-ui` action replaces `show-card`.** Its input is `{ messages }`: A2UI v1.0
  agent-to-renderer messages. One call creates one surface: a `createSurface` with its
  components and data model, then optional `updateComponents` and `updateDataModel` for the same
  surface. A later call shows a new surface; it never changes an earlier one. Every message we
  accept is valid A2UI v1.0 against our catalog.
- **Our own catalog, of Nuxt UI components.** Its id is
  `https://nuxtbuilder.dev/a2ui/catalogs/nuxt-ui/v1`. It has 21 components:
  - Layout: `Card`, `Row`, `Column`, `Tabs`, `Accordion`, `Separator`.
  - Display: `Text` (markdown), `Alert`, `Badge`, `Avatar` (initials, no image), `Table`,
    `Progress`, `Timeline`.
  - Input: `Input`, `Textarea`, `Select`, `Checkbox`, `Switch`, `RadioGroup`.
  - Action: `Button` (sends an action), `Link` (opens a page, ADR 0011's link rules).

  Its functions are only `required`, `email`, `length`, `and`, `or` and `not`, for `@checks`. A
  `@call` to anything else is refused, so nothing falls back to the agent. There is no `regex`: a
  pattern the model writes can backtrack for minutes in the page, and no check of the pattern
  rules that out.
- **A small core of our own, in ai-chat, pure TypeScript.** It validates a batch, applies it to a
  surface, resolves `@path` (JSON Pointer) and `@call`, and builds the `action`. No
  `@a2ui/web_core`.
- **The host checks the whole batch before anything is drawn.** Envelopes, ids (UAX #31), one
  `root`, every child id exists, the props of each component against the catalog, declared
  functions only. The components form a tree: each one is listed once, under one parent, with no
  cycle, so checking and drawing stay linear. A template holds no template. Limits: 200 KB of
  input, 100 components, depth 10, 100 rows a template or table draws, 1000 components drawn
  counting template rows, 20 KB of data model, values nested 32 deep, bounded strings. The check
  also draws the tree with its data, as the page would, and caps what that costs: 100,000
  characters of text, 5,000 table cells and 5,000 check calls. A data path grows an array one
  item at a time, at its end; an input never grows one, so a template draws only the rows that
  were checked. The check never throws. On failure the tool result is A2UI's
  `VALIDATION_FAILED` errors with their paths, so Claude can fix the call, and the chat draws
  nothing. The renderer checks the batch again before it draws, as in ADR 0011.
- **The tool's schema stays small.** It types the envelopes and gives each component only `id`
  and `component`; the catalog's props are in the description as short signatures, and the host
  checks them. A full union of 21 components with recursive dynamic values would be large and
  sent with every request.
- **A button sends an A2UI `action` as the user's next message.** The message text is the
  button's label, what the user pressed, followed by the action JSON in an `a2ui-action` block.
  Its `userMessage`, which the user never saw, travels only inside the action.
  The chat shows the text and a short summary of the values sent. Inputs bind both ways to the
  surface's data model, which stays in the page until an action sends it. A button whose
  `@checks` fail is disabled.
- **The rules of ADR 0011 stay.** A surface is the tool call; it never folds; only the latest
  reply's surfaces take actions, and only while no turn runs; links go to an app page or an
  `https` page and show their host; markdown is sanitized; `show-ui` is read-only, so it needs
  no approval, and an action is a message, so any change still needs one.
- Old chats keep their `show-card` cards: the timeline still draws them.

## Consequences

- We implement a stated subset of A2UI v1.0: `createSurface`, `updateComponents` and
  `updateDataModel` within a call, and `action` back. No `deleteSurface`, function RPC,
  `sendDataModel`, streaming, `Modal`, `regex` or `@index`. The `@catalogId` and `@metadata`
  mixins are accepted.
- What a user types into a surface is lost when the chat reloads, unless an action sent it.
- Another A2UI agent could target this renderer through our catalog id.
- Later: updating an earlier surface from a later call; plugins adding catalog components (a
  Jira ticket card); checking our output with `@a2ui/agent`'s validator in tests.
