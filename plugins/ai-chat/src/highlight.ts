// Code block highlighting for the chat page: Shiki with a light and dark theme pair, picked
// by the app's color mode. The JavaScript regex engine avoids WebAssembly, which the app's
// CSP blocks. Languages load on first use.
import type { HighlighterCore } from 'shiki/core'
import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { bundledLanguages } from 'shiki/langs'
import { sanitizeHighlightedHtml } from './markdown'

export type ColorMode = 'light' | 'dark'

/** The Shiki theme for each color mode. */
export const CODE_THEMES = {
  light: 'github-light-default',
  dark: 'github-dark-default'
} as const satisfies Record<ColorMode, string>

let highlighter: Promise<HighlighterCore> | undefined
function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [import('shiki/themes/github-light-default.mjs'), import('shiki/themes/github-dark-default.mjs')],
    langs: [],
    engine: createJavaScriptRegexEngine()
  })
  return highlighter
}

/**
 * Sanitized Shiki HTML for `code` in the theme of `mode`, or `undefined` for a language
 * Shiki doesn't know, to keep the plain block.
 */
export async function highlightCode(
  code: string,
  lang: string,
  mode: ColorMode
): Promise<string | undefined> {
  if (!Object.hasOwn(bundledLanguages, lang)) return undefined
  const shiki = await getHighlighter()
  if (!shiki.getLoadedLanguages().includes(lang)) {
    await shiki.loadLanguage(bundledLanguages[lang as keyof typeof bundledLanguages])
  }
  return sanitizeHighlightedHtml(shiki.codeToHtml(code, { lang, theme: CODE_THEMES[mode] }))
}
