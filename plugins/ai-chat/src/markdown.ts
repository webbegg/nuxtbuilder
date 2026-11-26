// A reply's markdown, as the chat page shows it: marked (GitHub-flavored, line breaks kept),
// then DOMPurify. Top-level code blocks come out as their own blocks, so the page renders
// them with a copy button and Shiki highlighting (see `highlight.ts`).
// Runs in the page: DOMPurify needs the DOM.
import createDOMPurify, { type DOMPurify, type ElementHook, type NodeHook } from 'dompurify'
import { Marked, type Token, type TokensList } from 'marked'

/** A piece of a rendered reply: sanitized HTML, or a code block to highlight. */
export type MarkdownBlock =
  | { kind: 'html'; html: string }
  | { kind: 'code'; code: string; lang?: string }

/** A web address: the host sends a new-window link to one to the system browser. */
const WEB_ADDRESS = /^https?:\/\//i

// DOM types as DOMPurify's typings name them: the plugin's typecheck has no DOM library.
type ReplyElement = Parameters<ElementHook>[0]
type ReplyNode = Parameters<NodeHook>[0]

const marked = new Marked({ gfm: true, breaks: true, async: false })

let purifier: DOMPurify | undefined
function purify(): DOMPurify {
  if (purifier) return purifier
  // Our own instance: the hook below must not reach other DOMPurify users in the app.
  purifier = createDOMPurify()
  purifier.addHook('afterSanitizeAttributes', (node) => {
    // DOMPurify walks on to the stand-in next, so its link goes through the rule below too.
    if (node.tagName === 'IMG') return node.replaceWith(imageStandIn(node))
    if (node.tagName !== 'A') return
    // A plain link click would navigate the app window away. The host sends new-window
    // http(s) links to the system browser, so web links open in a new window; any other
    // link keeps its text only.
    if (WEB_ADDRESS.test(node.getAttribute('href') ?? '')) {
      opensInBrowser(node)
    } else {
      node.removeAttribute('href')
      node.removeAttribute('target')
    }
  })
  return purifier
}

function opensInBrowser(link: ReplyElement): void {
  link.setAttribute('target', '_blank')
  link.setAttribute('rel', 'noopener noreferrer')
}

/**
 * What a reply shows for one of its images: none loads, since a remote image would load on its
 * own and its address could carry data out of the chat. A web image becomes a link to it, named
 * by its alt text (or its address); any other image, or one already inside a link, keeps only
 * its alt text.
 */
function imageStandIn(image: ReplyElement): ReplyNode {
  const document = image.ownerDocument
  const address = image.getAttribute('src') ?? ''
  const alt = image.getAttribute('alt') ?? ''
  if (!WEB_ADDRESS.test(address) || image.closest('a')) return document.createTextNode(alt)
  const link = document.createElement('a')
  link.setAttribute('href', address)
  opensInBrowser(link)
  link.textContent = alt || address
  return link
}

// What a reply may not hold, on top of DOMPurify's defaults: styles, which could restyle or
// cover the app; forms, which could ask for the API key; and media, which would load from the
// web on its own (images are handled by `imageStandIn`).
const FORBID_TAGS = [
  'style',
  'form',
  'input',
  'textarea',
  'select',
  'option',
  'button',
  'image',
  'feimage',
  'video',
  'audio',
  'source',
  'track'
]
/** Attributes of a reply that would load from the web on their own. */
const LOADING_ATTRIBUTES = ['background', 'poster']

/**
 * Sanitizes a reply's HTML for `v-html`: no scripts, styles, forms, media or images (see
 * `imageStandIn`); links as above.
 */
export function sanitizeHtml(html: string): string {
  return purify().sanitize(html, { FORBID_TAGS, FORBID_ATTR: ['style', ...LOADING_ATTRIBUTES] })
}

/**
 * Sanitizes Shiki's HTML for `v-html`, as `sanitizeHtml` but keeping the `style` attributes
 * Shiki colors the code with (the code itself is escaped text).
 */
export function sanitizeHighlightedHtml(html: string): string {
  return purify().sanitize(html, { FORBID_TAGS })
}

/**
 * Renders one text's markdown as blocks, one per top-level element, each sanitized on its own:
 * a block's HTML never combines with another's.
 */
export function renderMarkdown(text: string): MarkdownBlock[] {
  return createMarkdownRenderer()(text)
}

/**
 * `renderMarkdown` for a text that changes, such as a streamed reply: a block whose source is
 * unchanged keeps its HTML, so each update parses and sanitizes only the blocks that changed (the
 * last one, as a reply streams). It remembers only the blocks of the last text it rendered, and
 * renders every block again when the text's link definitions change, since they apply anywhere.
 */
export function createMarkdownRenderer(
  sanitize: (html: string) => string = sanitizeHtml
): (text: string) => MarkdownBlock[] {
  let rendered = new Map<string, string>()
  let renderedLinks = ''

  return (text) => {
    const tokens = marked.lexer(text)
    const links = JSON.stringify(tokens.links)
    const previous = links === renderedLinks ? rendered : new Map<string, string>()
    rendered = new Map()
    renderedLinks = links

    // marked ends a raw HTML block at a blank line, so a wrapper such as `<details>` may close
    // tokens later: a text with raw HTML keeps each run of prose between code blocks together.
    const grouped = tokens.some(token => token.type === 'html' && token.block)

    const blocks: MarkdownBlock[] = []
    let prose: Token[] = []
    const flushProse = (): void => {
      if (prose.length === 0) return
      const source = prose.map(token => token.raw).join('')
      const html = rendered.get(source) ?? previous.get(source)
        ?? sanitize(marked.parser(Object.assign(prose, { links: tokens.links }) as TokensList))
      rendered.set(source, html)
      // A link definition renders nothing.
      if (html !== '') blocks.push({ kind: 'html', html })
      prose = []
    }

    for (const token of tokens) {
      if (token.type === 'code') {
        flushProse()
        // The info string's first word is the language: "ts title=a.ts" → "ts".
        const lang = (token.lang as string | undefined)?.trim().split(/\s+/)[0]?.toLowerCase()
        blocks.push({ kind: 'code', code: token.text as string, ...(lang ? { lang } : {}) })
      } else if (token.type !== 'space') {
        prose.push(token)
        if (!grouped) flushProse()
      }
    }
    flushProse()
    return blocks
  }
}
