// The cards Claude shows in the chat (kit ADR 0011), A2UI-style: a card is declarative JSON built
// from a small catalog that the chat draws with its own components, never HTML or code. The
// `show-card` action takes it as its input, and the renderer checks it again before it draws.
// Pure: no Vue, Nuxt or Electron imports.
import { z } from 'zod'

/** The `show-card` action's tool (`mcp__app__<plugin id>__<name>`, see `app-tools.ts`). */
export const SHOW_CARD_TOOL = 'mcp__app__ai-chat__show-card'

/** Where a card's link or button goes: a page of the app, or a web page in the system browser. */
export type CardLink = { kind: 'page'; path: string } | { kind: 'web'; url: string }

// An absolute app path of plain segments, such as `/tasks/done`: no query, `..` or empty segment.
const APP_PATH = /^\/(?:[\w-]+(?:\/[\w-]+)*)?$/

// Whitespace, control characters and backslashes, which a URL parser drops or reads as `/`.
// eslint-disable-next-line no-control-regex -- control characters are what it finds
const UNCLEAR = /[\u0000-\u0020\u007f\\]/

/**
 * `target` as a card's link: an app page (`/tasks`) or an `https` page, as the URL the browser
 * would open; `undefined` otherwise.
 */
export function cardLinkOf(target: string): CardLink | undefined {
  if (APP_PATH.test(target)) return { kind: 'page', path: target }
  if (!target.startsWith('https://') || UNCLEAR.test(target)) return undefined
  try {
    const url = new URL(target)
    if (url.protocol !== 'https:' || url.hostname === '' || url.username !== '' || url.password !== '') {
      return undefined
    }
    return { kind: 'web', url: url.href }
  } catch {
    return undefined
  }
}

const text = (max: number) => z.string().min(1).max(max)
const link = z
  .string()
  .max(2000)
  .refine((target) => cardLinkOf(target) !== undefined, 'Use an app page path such as "/tasks", or an https:// URL.')
  .describe('An app page path such as "/tasks", or an https:// URL.')

const block = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('text'),
    text: text(2000).describe('Markdown.')
  }),
  z.object({
    type: z.literal('fields'),
    fields: z.array(z.object({ label: text(60), value: text(300) })).min(1).max(20)
  }),
  z.object({
    type: z.literal('list'),
    items: z
      .array(
        z.object({
          title: text(200),
          subtitle: text(300).optional(),
          badge: text(40).optional().describe('A short status or tag, such as "Open" or "10:00".'),
          link: link.optional()
        })
      )
      .min(1)
      .max(30)
  }),
  z.object({
    type: z.literal('buttons'),
    buttons: z
      .array(
        z.object({
          label: text(60),
          open: link
            .optional()
            .describe('Where the button goes. Without it, the button sends its label as the user\'s reply.')
        })
      )
      .min(1)
      .max(5)
  })
])

/** The `show-card` action's input: the card. */
export const CARD_INPUT = {
  title: text(120),
  subtitle: text(200).optional(),
  blocks: z.array(block).min(1).max(20)
}

const cardSchema = z.object(CARD_INPUT)

/** A card of the catalog. */
export type Card = z.infer<typeof cardSchema>
/** One block of a card. */
export type CardBlock = Card['blocks'][number]

/** `input` as a card of the catalog, without any field the catalog lacks; `undefined` if it is not one. */
export function cardOf(input: unknown): Card | undefined {
  const parsed = cardSchema.safeParse(input)
  return parsed.success ? parsed.data : undefined
}
