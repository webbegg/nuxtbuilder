import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import baseConfig from './base-config'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/**
 * Installs `name` in the app's node_modules and lists it in `field` of the app's package.json.
 * `packaging` is the source of the module its `nuxtbuilder.packaging` names, if any.
 */
function install(
  root: string,
  name: string,
  { packaging, field = 'dependencies' }: { packaging?: string; field?: string } = {}
): string {
  const dir = join(root, 'node_modules', ...name.split('/'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name,
      ...(packaging ? { nuxtbuilder: { packaging: './packaging.mjs' } } : {})
    })
  )
  if (packaging) writeFileSync(join(dir, 'packaging.mjs'), packaging)
  const manifest = join(root, 'package.json')
  const app = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : { name: 'app' }
  app[field] = { ...app[field], [name]: '*' }
  writeFileSync(manifest, JSON.stringify(app))
  return dir
}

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
  it('packs out/ into the asar and ships the Nuxt output as resources/nuxt', async () => {
    const config = await baseConfig({ projectDir: projectDir([]) })
    expect(config.files).toEqual(['out/**'])
    expect(config.extraResources).toEqual([{ from: '.output', to: 'nuxt', filter: ['**/*'] }])
    expect(config.directories).toEqual({ output: 'dist', buildResources: 'build' })
  })

  it('packs the files the app loads at runtime, such as its tray icon', async () => {
    const config = await baseConfig({
      projectDir: projectDir(['build/trayTemplate.png', 'build/trayTemplate@*x.png'])
    })
    expect(config.files).toEqual(['out/**', 'build/trayTemplate.png', 'build/trayTemplate@*x.png'])
  })

  it("registers the app's deep-link scheme with the system", async () => {
    const dir = projectDir([])
    writeFileSync(
      join(dir, '.nuxt', 'desktop', 'app-config.mjs'),
      'export default Object.freeze({"protocol":"notes"})\n'
    )
    const config = await baseConfig({ projectDir: dir })
    expect(config.protocols).toEqual([{ name: 'notes', schemes: ['notes'] }])
  })

  it('registers no scheme when the app sets none', async () => {
    const dir = projectDir([])
    writeFileSync(
      join(dir, '.nuxt', 'desktop', 'app-config.mjs'),
      'export default Object.freeze({})\n'
    )
    expect(await baseConfig({ projectDir: dir })).not.toHaveProperty('protocols')
    expect(await baseConfig({ projectDir: projectDir([]) })).not.toHaveProperty('protocols')
  })

  it('fails with a friendly error when the app has not run `nuxt prepare`', async () => {
    const dir = projectDir()
    await expect(baseConfig({ projectDir: dir })).rejects.toThrow(
      `Cannot find ${join(dir, '.nuxt', 'desktop', 'packaged-files.json')}. Run \`nuxt prepare\` (or \`nuxt build\`) in ${dir} first.`
    )
  })

  it("ships the files a plugin's packaging hook names unpacked, under resources/plugins/<package>", async () => {
    const root = projectDir([])
    install(root, '@acme/plugin-agent', {
      field: 'devDependencies',
      packaging:
        `export default ({ platform, arch }) => ` +
        `[{ from: '/store/agent-' + platform + '-' + arch, to: 'agent' }, { from: '/store/data', to: 'data/x.bin' }]\n`
    })
    const config = await baseConfig({ projectDir: root })
    expect(config.extraResources).toEqual([
      { from: '.output', to: 'nuxt', filter: ['**/*'] },
      {
        from: `/store/agent-${process.platform}-${process.arch}`,
        to: join('plugins', '@acme', 'plugin-agent', 'agent')
      },
      { from: '/store/data', to: join('plugins', '@acme', 'plugin-agent', 'data', 'x.bin') }
    ])
  })

  it('ignores the packages without a packaging hook and the ones not installed', async () => {
    const root = projectDir([])
    install(root, 'plain')
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ dependencies: { plain: '*', missing: '*' } })
    )
    const config = await baseConfig({ projectDir: root })
    expect(config.extraResources).toEqual([{ from: '.output', to: 'nuxt', filter: ['**/*'] }])
  })

  it('rejects a packaged file that would land outside the plugin folder', async () => {
    const root = projectDir([])
    install(root, 'escape', {
      packaging: `export default () => [{ from: '/store/x', to: '../nuxt/x' }]\n`
    })
    await expect(baseConfig({ projectDir: root })).rejects.toThrow(
      'The packaging hook of "escape" returned an invalid file: { from: "/store/x", to: "../nuxt/x" }. ' +
        '`from` must be an absolute path and `to` a relative path inside the plugin folder.'
    )
  })
})
