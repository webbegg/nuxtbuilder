import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('.', import.meta.url))

/** Every file under `dir` whose name ends with one of `extensions`, recursively. */
const filesIn = (dir: string, extensions: string[]): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return filesIn(path, extensions)
    return extensions.some((extension) => entry.name.endsWith(extension)) ? [path] : []
  })

const read = (path: string) => ({ path: relative(SRC, path), text: readFileSync(path, 'utf8') })

describe('ai-chat plugin boundaries', () => {
  it('imports nothing from electron: the host reaches it through the main context', () => {
    const sources = filesIn(SRC, ['.ts', '.vue']).map(read)

    expect(sources.length).toBeGreaterThan(0)
    for (const { path, text } of sources) {
      expect(text, path).not.toMatch(/from\s+['"]electron(\/[^'"]*)?['"]/)
      expect(text, path).not.toMatch(/(require|import)\(\s*['"]electron(\/[^'"]*)?['"]\s*\)/)
    }
  })

  // The UI inherits the app's theme: Nuxt UI components and semantic utilities only.
  it('brings no colors of its own into its UI', () => {
    const components = filesIn(join(SRC, 'runtime'), ['.vue']).map(read)
    const palette =
      'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|' +
      'fuchsia|pink|rose|slate|gray|zinc|neutral|stone|black|white'

    expect(components.length).toBeGreaterThan(0)
    for (const { path, text } of components) {
      expect(text, `${path}: hex color`).not.toMatch(/#[0-9a-f]{3,8}\b/i)
      expect(text, `${path}: color function`).not.toMatch(/\b(rgba?|hsla?|oklch|oklab)\(/i)
      expect(text, `${path}: palette utility`).not.toMatch(
        new RegExp(`\\b[a-z-]+-(${palette})(-\\d{2,3})?\\b`)
      )
      expect(text, `${path}: style block`).not.toMatch(/<style\b/)
      expect(text, `${path}: inline style`).not.toMatch(/\sstyle=/)
    }
  })
})
