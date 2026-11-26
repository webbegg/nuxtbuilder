import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assertManifestExists,
  defineDesktopConfig,
  desktopAliases,
  externalizeExclude,
  generatedDir,
  mainEntry,
  manifestPath,
  preloadEntry,
  readAppId
} from './config.mts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** An app root with (or without) the generated manifest, and an optional package.json. */
function appRoot(
  options: {
    manifest?: boolean
    /** A generated file left out, as from a `nuxt prepare` of an older version. */
    without?: string
    dependencies?: Record<string, string>
    /** Content of `electron-builder.yml`; `null` writes none. */
    builderConfig?: string | null
  } = {}
): string {
  const {
    manifest = true,
    without,
    dependencies,
    builderConfig = 'appId: com.acme.notes\n'
  } = options
  const root = mkdtempSync(join(tmpdir(), 'desktop-config-'))
  dirs.push(root)
  if (manifest) {
    mkdirSync(join(root, '.nuxt', 'desktop'), { recursive: true })
    for (const file of ['main-contributions.mjs', 'app-config.mjs', 'channels.mjs', 'shell.mjs']) {
      if (file !== without)
        writeFileSync(join(root, '.nuxt', 'desktop', file), 'export default []\n')
    }
  }
  if (dependencies) writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies }))
  if (builderConfig !== null) writeFileSync(join(root, 'electron-builder.yml'), builderConfig)
  return root
}

describe('generated paths', () => {
  it('points at .nuxt/desktop inside the app root', () => {
    expect(generatedDir('/apps/q')).toBe(resolve('/apps/q', '.nuxt', 'desktop'))
    expect(manifestPath('/apps/q')).toBe(
      resolve('/apps/q', '.nuxt', 'desktop', 'main-contributions.mjs')
    )
  })

  it('aliases each generated module to its file', () => {
    expect(desktopAliases('/apps/q')).toEqual({
      '#desktop/main-contributions': resolve('/apps/q/.nuxt/desktop/main-contributions.mjs'),
      '#desktop/app-config': resolve('/apps/q/.nuxt/desktop/app-config.mjs'),
      '#desktop/channels': resolve('/apps/q/.nuxt/desktop/channels.mjs'),
      '#desktop/shell': resolve('/apps/q/.nuxt/desktop/shell.mjs')
    })
  })
})

describe('assertManifestExists', () => {
  it('accepts an app root with the generated manifest', () => {
    expect(() => assertManifestExists(appRoot())).not.toThrow()
  })

  it('tells the developer to run nuxt prepare in the app root when it is missing', () => {
    const root = appRoot({ manifest: false })
    expect(() => assertManifestExists(root)).toThrow(
      new RegExp(`main-contributions\\.mjs.*nuxt prepare.*${root.replace(/[\\/]/g, '.')}`, 's')
    )
  })

  // An app prepared by an older version lacks the files added since, such as shell.mjs.
  it.each(['shell.mjs', 'channels.mjs', 'app-config.mjs'])(
    'tells the developer to run nuxt prepare when %s is missing',
    (file) => {
      const root = appRoot({ without: file })
      expect(() => assertManifestExists(root)).toThrow(
        new RegExp(`${file.replace('.', '\\.')}.*nuxt prepare`, 's')
      )
    }
  )
})

describe('externalizeExclude', () => {
  it('bundles framework packages so their TypeScript source is compiled', () => {
    expect(
      externalizeExclude({
        '@nuxtbuilder/kit': 'workspace:*',
        '@nuxtbuilder/plugin-hello': 'workspace:*',
        '@electron-toolkit/utils': '^4.0.0'
      })
    ).toEqual(['@nuxtbuilder/kit', '@nuxtbuilder/plugin-hello'])
  })

  it('also bundles the packages the app lists explicitly', () => {
    expect(
      externalizeExclude({ 'acme-plugin': '1.0.0', lodash: '4.0.0' }, ['acme-plugin'])
    ).toEqual(['acme-plugin'])
  })

  it('keeps ordinary dependencies external and tolerates no dependencies', () => {
    expect(externalizeExclude({ lodash: '4.0.0' })).toEqual([])
    expect(externalizeExclude(undefined)).toEqual([])
  })

  it('does not match a package that merely starts with the scope name', () => {
    expect(externalizeExclude({ '@nuxtbuilder-evil/x': '1.0.0', nuxtbuilder: '1.0.0' })).toEqual([])
  })
})

describe('defineDesktopConfig', () => {
  it('fails with the friendly error when the manifest has not been generated', () => {
    expect(() => defineDesktopConfig({ appRoot: appRoot({ manifest: false }) })).toThrow(
      /nuxt prepare/
    )
  })

  it('gives main the manifest, app config and shell aliases, and preload the channels and shell aliases', () => {
    const root = appRoot()
    const config = defineDesktopConfig({ appRoot: root, projectRoot: root })
    expect(config.main?.resolve?.alias).toEqual({
      '#desktop/main-contributions': manifestPath(root),
      '#desktop/app-config': join(generatedDir(root), 'app-config.mjs'),
      '#desktop/shell': join(generatedDir(root), 'shell.mjs')
    })
    expect(config.preload?.resolve?.alias).toEqual({
      '#desktop/channels': join(generatedDir(root), 'channels.mjs'),
      '#desktop/shell': join(generatedDir(root), 'shell.mjs')
    })
  })

  it('reads the generated files from the project root when no app root is given', () => {
    const root = appRoot()
    const config = defineDesktopConfig({ projectRoot: root })
    expect(config.main?.resolve?.alias).toEqual({
      '#desktop/main-contributions': manifestPath(root),
      '#desktop/app-config': join(generatedDir(root), 'app-config.mjs'),
      '#desktop/shell': join(generatedDir(root), 'shell.mjs')
    })
  })

  it('does not build a renderer: the window loads the Nuxt app', () => {
    expect(
      defineDesktopConfig({ appRoot: appRoot(), projectRoot: appRoot() }).renderer
    ).toBeUndefined()
  })

  it('excludes the project framework dependencies from externalization in main and preload', () => {
    const project = appRoot({
      dependencies: { '@nuxtbuilder/plugin-hello': 'workspace:*', '@electron-toolkit/utils': '^4' }
    })
    const config = defineDesktopConfig({ appRoot: appRoot(), projectRoot: project })
    expect(config.main?.build?.externalizeDeps).toEqual({ exclude: ['@nuxtbuilder/plugin-hello'] })
    expect(config.preload?.build?.externalizeDeps).toEqual({
      exclude: ['@nuxtbuilder/plugin-hello']
    })
  })

  it('reads dependencies from a project root without a package.json as none', () => {
    const config = defineDesktopConfig({ appRoot: appRoot(), projectRoot: appRoot() })
    expect(config.main?.build?.externalizeDeps).toEqual({ exclude: [] })
  })

  it('adds the bundle option to the exclusions', () => {
    const project = appRoot({ dependencies: { 'acme-plugin': '1.0.0' } })
    const config = defineDesktopConfig({
      appRoot: appRoot(),
      projectRoot: project,
      bundle: ['acme-plugin']
    })
    expect(config.main?.build?.externalizeDeps).toEqual({ exclude: ['acme-plugin'] })
  })

  it('merges per-process overrides without dropping the generated aliases', () => {
    const root = appRoot()
    const config = defineDesktopConfig({
      appRoot: root,
      projectRoot: root,
      main: { resolve: { alias: { '@': '/src' } }, build: { sourcemap: true } },
      preload: { build: { minify: false } }
    })
    expect(config.main?.resolve?.alias).toEqual({
      '#desktop/main-contributions': manifestPath(root),
      '#desktop/app-config': join(generatedDir(root), 'app-config.mjs'),
      '#desktop/shell': join(generatedDir(root), 'shell.mjs'),
      '@': '/src'
    })
    expect(config.main?.build?.sourcemap).toBe(true)
    expect(config.preload?.build?.minify).toBe(false)
    expect(config.preload?.resolve?.alias).toHaveProperty('#desktop/channels')
  })

  it("builds this package's own main and preload sources by default", () => {
    const config = defineDesktopConfig({ appRoot: appRoot(), projectRoot: appRoot() })
    expect(config.main?.build?.lib).toMatchObject({ entry: mainEntry })
    expect(config.preload?.build?.lib).toMatchObject({ entry: preloadEntry })
    expect(mainEntry.endsWith(join('src', 'main', 'index.ts'))).toBe(true)
    expect(preloadEntry.endsWith(join('src', 'preload', 'index.ts'))).toBe(true)
    expect(existsSync(mainEntry) && existsSync(preloadEntry)).toBe(true)
  })

  it('lets an app point main and preload at its own entries', () => {
    const config = defineDesktopConfig({
      appRoot: appRoot(),
      projectRoot: appRoot(),
      main: { build: { lib: { entry: '/app/main.ts' } } },
      preload: { build: { lib: { entry: '/app/preload.ts' } } }
    })
    expect(config.main?.build?.lib).toMatchObject({ entry: '/app/main.ts' })
    expect(config.preload?.build?.lib).toMatchObject({ entry: '/app/preload.ts' })
  })

  it('always emits CommonJS .cjs files, whatever the "type" of the app package is', () => {
    // A "type": "module" app would otherwise get an ES module preload, which the
    // sandbox cannot load.
    const config = defineDesktopConfig({ appRoot: appRoot(), projectRoot: appRoot() })
    for (const processConfig of [config.main, config.preload]) {
      expect(processConfig?.build?.rollupOptions?.output).toMatchObject({
        format: 'cjs',
        entryFileNames: '[name].cjs',
        chunkFileNames: '[name]-[hash].cjs'
      })
    }
  })
})

describe('readAppId', () => {
  it("reads the appId from the project's electron-builder.yml", () => {
    expect(readAppId(appRoot({ builderConfig: 'appId: com.example.app\nproductName: x\n' }))).toBe(
      'com.example.app'
    )
  })

  it('accepts a quoted value and a trailing comment', () => {
    expect(readAppId(appRoot({ builderConfig: "productName: x\nappId: 'com.a.b' # id\n" }))).toBe(
      'com.a.b'
    )
    expect(readAppId(appRoot({ builderConfig: 'appId: "com.c.d"\r\n' }))).toBe('com.c.d')
  })

  it('ignores a nested appId key', () => {
    expect(readAppId(appRoot({ builderConfig: 'mac:\n  appId: com.nested\n' }))).toBeUndefined()
  })

  it('returns undefined without an electron-builder.yml', () => {
    expect(readAppId(appRoot({ builderConfig: null }))).toBeUndefined()
  })
})

describe('defineDesktopConfig: app ID', () => {
  it("injects the project's own app ID into the main build only", () => {
    const project = appRoot({ builderConfig: 'appId: com.example.app\n' })
    const config = defineDesktopConfig({ appRoot: appRoot(), projectRoot: project })
    expect(config.main?.define).toEqual({ __NUXTBUILDER_APP_ID__: '"com.example.app"' })
    expect(config.preload?.define).toBeUndefined()
  })

  it('lets the appId option override the packaging config', () => {
    const config = defineDesktopConfig({
      appRoot: appRoot(),
      projectRoot: appRoot(),
      appId: 'com.override.app'
    })
    expect(config.main?.define).toEqual({ __NUXTBUILDER_APP_ID__: '"com.override.app"' })
  })

  it('fails with a friendly error when no app ID can be found', () => {
    const project = appRoot({ builderConfig: null })
    expect(() => defineDesktopConfig({ appRoot: appRoot(), projectRoot: project })).toThrow(
      new RegExp(`app ID.*electron-builder\\.yml.*${project.replace(/[\\/]/g, '.')}`, 's')
    )
  })
})
