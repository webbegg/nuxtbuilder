import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import baseConfig from './base-config'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** An app folder with (or without) the `packaged-files.json` that `nuxt prepare` writes. */
function projectDir(packagedFiles?: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'builder-base-'))
  dirs.push(root)
  if (packagedFiles) {
    mkdirSync(join(root, '.nuxt', 'desktop'), { recursive: true })
    writeFileSync(
      join(root, '.nuxt', 'desktop', 'packaged-files.json'),
      JSON.stringify(packagedFiles)
    )
  }
  return root
}

describe('base packaging config', () => {
  it('packs out/ into the asar and ships the Nuxt output as resources/nuxt', () => {
    const config = baseConfig({ projectDir: projectDir([]) })
    expect(config.files).toEqual(['out/**'])
    expect(config.extraResources).toEqual([{ from: '.output', to: 'nuxt', filter: ['**/*'] }])
    expect(config.directories).toEqual({ output: 'dist', buildResources: 'build' })
  })

  it('packs the files the app loads at runtime, such as its tray icon', () => {
    const config = baseConfig({
      projectDir: projectDir(['build/trayTemplate.png', 'build/trayTemplate@*x.png'])
    })
    expect(config.files).toEqual(['out/**', 'build/trayTemplate.png', 'build/trayTemplate@*x.png'])
  })

  it('fails with a friendly error when the app has not run `nuxt prepare`', () => {
    const dir = projectDir()
    expect(() => baseConfig({ projectDir: dir })).toThrow(
      `Cannot find ${join(dir, '.nuxt', 'desktop', 'packaged-files.json')}. Run \`nuxt prepare\` (or \`nuxt build\`) in ${dir} first.`
    )
  })
})
