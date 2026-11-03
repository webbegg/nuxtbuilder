import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { loadNuxtConfig } from 'nuxt/kit'
import { appLintConfig, stylistic } from '@nuxtbuilder/core/eslint'

const coreDir = fileURLToPath(new URL('..', import.meta.url))
const fixturesDir = fileURLToPath(new URL('../node_modules/.cache/eslint-preset-test', import.meta.url))

let rootDir: string | undefined
afterEach(async () => {
  if (rootDir) await rm(rootDir, { recursive: true, force: true })
  rootDir = undefined
})

describe('the app lint configuration', () => {
  it('ignores the electron-vite and electron-builder output', () => {
    expect(appLintConfig).toContainEqual({ ignores: ['out', 'dist'] })
  })

  it('checks Tailwind classes against core\'s stylesheet', () => {
    const settings = appLintConfig
      .map(config => config.settings?.['better-tailwindcss'] as { entryPoint?: string } | undefined)
      .find(Boolean)
    expect(settings?.entryPoint).toBe(join(coreDir, 'app', 'assets', 'css', 'main.css'))
    expect(existsSync(settings!.entryPoint!)).toBe(true)
  })
})

describe('the default stylistic settings', () => {
  it('reach the eslint options of an app that extends core', async () => {
    await mkdir(fixturesDir, { recursive: true })
    rootDir = await mkdtemp(join(fixturesDir, 'app-'))
    const options = await loadNuxtConfig({ cwd: rootDir, overrides: { extends: [coreDir] } })
    expect((options as { eslint?: unknown }).eslint).toEqual({
      config: { stylistic: { commaDangle: 'never', braceStyle: '1tbs' } }
    })
    expect(stylistic).toEqual({ commaDangle: 'never', braceStyle: '1tbs' })
  }, 60_000)
})
