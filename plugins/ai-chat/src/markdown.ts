// A reply's markdown, as the chat page shows it: marked (GitHub-flavored, line breaks kept),
// then DOMPurify. Top-level code blocks come out as their own blocks, so the page renders
// them with a copy button and Shiki highlighting (see `highlight.ts`).
// Runs in the page: DOMPurify needs the DOM.
import createDOMPurify, { type DOMPurify } from 'dompurify'
import { Marked, type Token, type TokensList } from 'marked'

/** A piece of a rendered reply: sanitized HTML, or a code block to highlight. */
export type MarkdownBlock =
  | { kind: 'html'; html: string }
  | { kind: 'code'; code: string; lang?: string }

const marked = new Marked({ gfm: true, breaks: true, async: false })

let purifier: DOMPurify | undefined
function purify(): DOMPurify {
  if (purifier) return purifier
  // Our own instance: the hook below must not reach other DOMPurify users in the app.
  purifier = createDOMPurify()
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName !== 'A') return
    // A plain link click would navigate the app window away. The host sends new-window
    // http(s) links to the system browser, so web links open in a new window; any other
    // link keeps its text only.
    if (/^https?:\/\//i.test(node.getAttribute('href') ?? '')) {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    } else {
      node.removeAttribute('href')
      node.removeAttribute('target')
    }
  })
  return purifier
}

// What a reply may not hold, on top of DOMPurify's defaults: styles, which could restyle or
// cover the app, and forms, which could ask for the API key.
const FORBID_TAGS = ['style', 'form', 'input', 'textarea', 'select', 'option', 'button']

/** Sanitizes a reply's HTML for `v-html`: no scripts, styles or forms; links as above. */
export function sanitizeHtml(html: string): string {
  return purify().sanitize(html, { FORBID_TAGS, FORBID_ATTR: ['style'] })
}

/**
 * Sanitizes Shiki's HTML for `v-html`, as `sanitizeHtml` but keeping the `style` attributes
 * Shiki colors the code with (the code itself is escaped text).
 */
export function sanitizeHighlightedHtml(html: string): string {
  return purify().sanitize(html, { FORBID_TAGS })
}

export function renderMarkdown(text: string): MarkdownBlock[] {
  const tokens = marked.lexer(text)
  const blocks: MarkdownBlock[] = []
  let prose: Token[] = []

  const flushProse = () => {
    if (prose.length === 0) return
    const list = Object.assign(prose, { links: tokens.links }) as TokensList
    blocks.push({ kind: 'html', html: sanitizeHtml(marked.parser(list)) })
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
    }
  }
  flushProse()
  return blocks
}
