# 11. Claude shows cards in the chat

Date: 2026-11-26. Status: superseded by ADR 0012 (A2UI surfaces). The timeline still draws
the cards of older chats.

## Context

ADR 0009 gave the assistant the app's actions. Their results come back as JSON for the model, and
the chat shows only Claude's text about them. A list of tickets, a day's agenda or a choice
between options reads better as a card than as paragraphs. Google's A2UI and agent-native's
generative UI let the agent describe UI that the client draws. A2UI sends declarative JSON built
from a catalog of components the client trusts, never code. agent-native renders sandboxed HTML.

## Decision

- **Claude makes the cards, A2UI-style.** ai-chat adds a `show-card` action. Its input is the card,
  built from a small catalog that ai-chat draws with Nuxt UI. It takes no HTML, no script and no
  style. The schema (zod) checks it on the way in, and the renderer checks it again before it
  draws.
- **The catalog.** A card has a title, an optional subtitle and 1 to 20 blocks:
  - `text`: markdown, drawn like a reply (sanitized).
  - `fields`: label and value pairs.
  - `list`: items with a title, and an optional subtitle, badge and link.
  - `buttons`: up to 5 buttons.

  There is no nesting, so the schema has no recursion and fits a tool's input schema. Every
  text has a length limit.
- **Links and buttons only show and say things; they never change data.**
  - A link, or a button with `open`, goes to an app page (an absolute path such as `/tasks`)
    or opens an `https` page in the system browser. Anything else is not a link. A web link
    shows its host, because the card's text may quote someone else and say anything.
  - Any other button sends its own label as the user's next message, so what the user clicks
    is what they say. Changes still go through actions and their approval card.
  - Only the latest reply's cards take replies, and only while no turn runs. An earlier card's
    choice would answer a question nobody is asking any more; its links still work.
- **`show-card` is read-only.** It changes nothing, so it runs without the approval card. Its
  result tells the model that the card is shown.
- **The card is the tool call.** The timeline shows a `show-card` call as a card, not as a tool
  row, and never folds it under "Worked for". A chat reopened from history reads its tool calls
  from the transcript, so its cards come back with no new storage.
- Only the assistant panel's chats have it, as with every action (ADR 0009).

## Consequences

- Cards cost output tokens, and the model decides when to use one. The action's description
  tells it when a card helps, and not to repeat the card in text.
- A card can show text that other people wrote, taken from an action's result. That text is
  drawn as sanitized markdown or plain text, and links follow the rules above. This is the same
  exposure as a reply.
- This is not the A2UI wire format (surfaces, data model and streaming updates). A card is one
  tool call, drawn whole. An A2UI renderer can come later if another agent needs to speak it.
- Cards from actions themselves, such as jira drawing its tickets, can reuse the catalog later.
