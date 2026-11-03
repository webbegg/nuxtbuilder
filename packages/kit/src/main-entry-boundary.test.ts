import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// `@nuxtbuilder/kit/main` is bundled into the Electron main process, so its
// module graph must not reach Nuxt (or Electron, which it describes structurally).
// `@nuxtbuilder/kit/testing` builds on it and must not reach a test runner either.
const GRAPH = ['main.ts', 'types.ts', 'testing.ts']

function importSpecifiers(file: string): string[] {
  const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
  return [...source.matchAll(/(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/g)].map(
    (match) => match[1]!
  )
}

describe('@nuxtbuilder/kit/main module graph', () => {
  it.each(GRAPH)('%s only imports from within the nuxt-free graph', (file) => {
    for (const specifier of importSpecifiers(file)) {
      expect(specifier, `${file} imports ${specifier}`).toMatch(/^\.\/(main|types)$/)
    }
  })
})
