// Code block highlighting for the chat page: Shiki with a theme of CSS variables that fall back
// to Nuxt UI's (`--ui-*`), so highlighted code follows the app's theme and color mode by
// itself. An app can recolor a token with its `--ai-chat-code-*` variable. The JavaScript
// regex engine avoids WebAssembly, which the app's CSP blocks. Languages load on first use.
import type { HighlighterCore } from 'shiki/core'
import { createCssVariablesTheme, createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { bundledLanguages } from 'shiki/langs'
import { sanitizeHighlightedHtml } from './markdown'

/** The Nuxt UI color each of Shiki's theme variables falls back to. */
const NUXT_UI_COLORS = {
  'foreground': 'var(--ui-text)',
  'background': 'var(--ui-bg-elevated)',
  'token-keyword': 'var(--ui-primary)',
  'token-string': 'var(--ui-success)',
  'token-string-expression': 'var(--ui-success)',
  'token-comment': 'var(--ui-text-muted)',
  'token-constant': 'var(--ui-warning)',
  'token-function': 'var(--ui-info)',
  'token-parameter': 'var(--ui-text-toned)',
  'token-punctuation': 'var(--ui-text-toned)',
  'token-link': 'var(--ui-primary)',
  'token-inserted': 'var(--ui-success)',
  'token-deleted': 'var(--ui-error)',
  'token-changed': 'var(--ui-warning)'
}

const CODE_THEME = createCssVariablesTheme({
  name: 'ai-chat-code',
  variablePrefix: '--ai-chat-code-',
  variableDefaults: NUXT_UI_COLORS
})

let highlighter: Promise<HighlighterCore> | undefined
function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [CODE_THEME],
    langs: [],
    engine: createJavaScriptRegexEngine()
  })
  return highlighter
}

/**
 * Sanitized Shiki HTML for `code`, or `undefined` for a language Shiki doesn't know, to keep
 * the plain block.
 */
export async function highlightCode(code: string, lang: string): Promise<string | undefined> {
  if (!Object.hasOwn(bundledLanguages, lang)) return undefined
  const shiki = await getHighlighter()
  if (!shiki.getLoadedLanguages().includes(lang)) {
    await shiki.loadLanguage(bundledLanguages[lang as keyof typeof bundledLanguages])
  }
  return sanitizeHighlightedHtml(shiki.codeToHtml(code, { lang, theme: CODE_THEME.name! }))
}
