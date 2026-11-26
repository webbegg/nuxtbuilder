import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Real `electron-vite build` runs against a fixture manifest in a scratch directory.
// They prove what a unit test cannot: what ends up in out/main and out/preload.

const electronRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const bin = join(electronRoot, 'node_modules', '.bin', 'electron-vite')
const pluginEntry = join(electronRoot, 'test', 'fixtures', 'hello-plugin', 'main.ts')
const factory = join(electronRoot, 'src', 'vite', 'index.mts')
const FIXTURE_APP_ID = 'com.fixture.app'
const PROJECT_APP_ID = 'com.fixture.project'

const scratch: string[] = []
afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})

/** A fake Nuxt app root holding the files `@nuxtbuilder/core` would generate. */
function fixtureApp(): string {
  const appRoot = mkdtempSync(join(tmpdir(), 'bundle-app-'))
  scratch.push(appRoot)
  const generated = join(appRoot, '.nuxt', 'desktop')
  mkdirSync(generated, { recursive: true })
  writeFileSync(
    join(generated, 'main-contributions.mjs'),
    // The same shape `@nuxtbuilder/core` renders: a lazy loader per plugin.
    `export default [{ id: 'fixture', channels: ['plugin:fixture:ping'], ` +
      `options: { clientSecret: 'FIXTURE_OPTION_SECRET' }, ` +
      `load: () => import(${JSON.stringify(pluginEntry)}) }]\n`
  )
  writeFileSync(
    join(generated, 'channels.mjs'),
    `export default Object.freeze(['plugin:fixture:ping'])\n`
  )
  writeFileSync(
    join(generated, 'app-config.mjs'),
    `export default Object.freeze({"tray":{"tooltip":"FIXTURE_TRAY_TOOLTIP"}})\n`
  )
  writeFileSync(
    join(generated, 'shell.mjs'),
    `export default Object.freeze({"assistantPanel":"fixture-panel-owner"})\n`
  )
  return appRoot
}

function build(options: {
  cwd: string
  appRoot: string
  useFactory: boolean
  /** Build this project's own src/main and src/preload instead of the package's. */
  ownEntries?: boolean
}): {
  /** `out/main/index.cjs` only. */
  main: string
  /** Every chunk next to it (lazy plugin modules end up here). */
  mainChunks: string
  preload: string
  output: string
  outDir: string
} {
  const { cwd, appRoot, useFactory, ownEntries = false } = options
  const out = mkdtempSync(join(tmpdir(), 'bundle-out-'))
  scratch.push(out)
  const config = join(out, 'electron.vite.config.mjs')
  writeFileSync(
    config,
    useFactory
      ? `import { defineDesktopConfig } from ${JSON.stringify(factory)}\n` +
          `export default defineDesktopConfig({ appRoot: ${JSON.stringify(appRoot)}${
            // This package has no packaging config of its own; scratch projects do.
            cwd === electronRoot ? `, appId: ${JSON.stringify(FIXTURE_APP_ID)}` : ''
          }${
            ownEntries
              ? `, main: { build: { lib: { entry: ${JSON.stringify(join(cwd, 'src/main/index.ts'))} } } }` +
                `, preload: { build: { lib: { entry: ${JSON.stringify(join(cwd, 'src/preload/index.ts'))} } } }`
              : ''
          } })\n`
      : // The same aliases, without the factory's externalization rules.
        `import { desktopAliases } from ${JSON.stringify(join(electronRoot, 'src/vite/config.mts'))}\n` +
          `const a = desktopAliases(${JSON.stringify(appRoot)})\n` +
          `export default {\n` +
          `  main: { resolve: { alias: { '#desktop/main-contributions': a['#desktop/main-contributions'] } } },\n` +
          `  preload: { resolve: { alias: { '#desktop/channels': a['#desktop/channels'], '#desktop/shell': a['#desktop/shell'] } } }\n` +
          `}\n`
  )
  const result = spawnSync(bin, ['build', '--config', config, '--outDir', join(out, 'out')], {
    cwd,
    encoding: 'utf8'
  })
  const output = `${result.stdout}\n${result.stderr}`
  if (result.status !== 0) throw new Error(`electron-vite build failed:\n${output}`)
  // The factory always emits .cjs; the bare aliases keep electron-vite's default name.
  const file = useFactory ? 'index.cjs' : 'index.js'
  const outDir = join(out, 'out')
  return {
    main: readFileSync(join(outDir, 'main', file), 'utf8'),
    mainChunks: readdirSync(join(outDir, 'main'))
      .filter((name) => name !== file && /\.c?js$/.test(name))
      .map((name) => readFileSync(join(outDir, 'main', name), 'utf8'))
      .join('\n'),
    preload: readFileSync(join(outDir, 'preload', file), 'utf8'),
    output,
    outDir
  }
}

const requires = (source: string): string[] =>
  [...source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1])

describe('electron-vite build with a plugin contribution', () => {
  let built: ReturnType<typeof build>
  beforeAll(() => {
    built = build({ cwd: electronRoot, appRoot: fixtureApp(), useFactory: true })
  }, 120_000)

  it('bundles the plugin entry and @nuxtbuilder/kit/main into out/main', () => {
    const main = `${built.main}\n${built.mainChunks}`
    expect(main).toContain('FIXTURE_PLUGIN_PONG')
    expect(main).toContain('plugin:fixture:ping')
    expect(main).not.toMatch(/(?:require|import)\([^)]*@nuxtbuilder/)
  })

  it('keeps the plugin module lazy: a chunk next to index.cjs, not evaluated with it', () => {
    // A plugin that throws at the top level must fail inside registration, so its code
    // may not run while index.cjs loads.
    expect(built.main).not.toContain('FIXTURE_PLUGIN_PONG')
    expect(built.mainChunks).toContain('FIXTURE_PLUGIN_PONG')
    expect(built.main).toMatch(/require\(["']\.\/[^"']+\.cjs["']\)/)
  })

  it('inlines the channel allowlist into the preload', () => {
    expect(built.preload).toContain('plugin:fixture:ping')
    expect(built.preload).not.toContain('FIXTURE_PLUGIN_PONG')
  })

  it('writes the plugin options into out/main only, never into the preload', () => {
    expect(built.main).toContain('FIXTURE_OPTION_SECRET')
    expect(built.preload).not.toContain('FIXTURE_OPTION_SECRET')
  })

  it('keeps the sandboxed preload free of any require but electron', () => {
    expect(requires(built.preload)).toEqual(['electron'])
  })
})

/** A scratch project whose package.json drives electron-vite's externalization. */
function project(type?: 'module'): string {
  const root = mkdtempSync(join(tmpdir(), 'bundle-project-'))
  scratch.push(root)
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      name: 'app',
      type,
      main: './out/main/index.js',
      dependencies: { '@nuxtbuilder/kit': '*' }
    })
  )
  writeFileSync(join(root, 'electron-builder.yml'), `appId: ${PROJECT_APP_ID}\n`)
  symlinkSync(join(electronRoot, 'node_modules'), join(root, 'node_modules'), 'dir')
  mkdirSync(join(root, 'src', 'main'), { recursive: true })
  mkdirSync(join(root, 'src', 'preload'), { recursive: true })
  writeFileSync(
    join(root, 'src', 'main', 'index.ts'),
    `import contributions from '#desktop/main-contributions'\nconsole.log(contributions)\n`
  )
  writeFileSync(
    join(root, 'src', 'preload', 'index.ts'),
    `import channels from '#desktop/channels'\nconsole.log(channels)\n`
  )
  return root
}

describe('a project that lists @nuxtbuilder packages in dependencies', () => {
  it('externalizes them by default, which would break the packaged main bundle', () => {
    const { main, mainChunks } = build({
      cwd: project(),
      appRoot: fixtureApp(),
      useFactory: false
    })
    expect(requires(`${main}\n${mainChunks}`)).toContain('@nuxtbuilder/kit/main')
  }, 120_000)

  it('bundles them when the config comes from defineDesktopConfig', () => {
    const { main, mainChunks } = build({
      cwd: project(),
      appRoot: fixtureApp(),
      useFactory: true,
      ownEntries: true
    })
    expect(requires(`${main}\n${mainChunks}`)).not.toContain('@nuxtbuilder/kit/main')
    expect(mainChunks).toContain('FIXTURE_PLUGIN_PONG')
  }, 120_000)

  it('emits CommonJS main and preload even for a "type": "module" app', () => {
    const { main, preload } = build({
      cwd: project('module'),
      appRoot: fixtureApp(),
      useFactory: true,
      ownEntries: true
    })
    for (const source of [main, preload]) {
      expect(source).toMatch(/^"use strict";/)
      expect(source).not.toMatch(/^(import|export) /m)
    }
  }, 120_000)
})

describe('the factory with its default main and preload entries', () => {
  // No `ownEntries`: the app config is the one-liner `defineDesktopConfig({ appRoot })`,
  // built from an app-like root whose package.json lists @nuxtbuilder packages.
  let built: ReturnType<typeof build>
  beforeAll(() => {
    built = build({ cwd: project('module'), appRoot: fixtureApp(), useFactory: true })
  }, 120_000)

  it('emits out/main/index.cjs and out/preload/index.cjs', () => {
    expect(existsSync(join(built.outDir, 'main', 'index.cjs'))).toBe(true)
    expect(existsSync(join(built.outDir, 'preload', 'index.cjs'))).toBe(true)
  })

  it('loads the preload file that was actually emitted', () => {
    // The main bundle builds the path at runtime from __dirname; it must point at the
    // sibling out/preload/index.cjs the same build produced.
    const reference = /join\(__dirname,\s*["']([^"']*preload[^"']*)["']\)/.exec(built.main)
    expect(reference?.[1]).toBe('../preload/index.cjs')
    expect(existsSync(resolve(built.outDir, 'main', reference![1]))).toBe(true)
  })

  it("bakes the project's own app ID and the app's desktop config into main", () => {
    const main = `${built.main}\n${built.mainChunks}`
    expect(main).toContain(JSON.stringify(PROJECT_APP_ID))
    expect(main).toContain('FIXTURE_TRAY_TOOLTIP')
    expect(main).not.toMatch(/["']com\.electron["']/)
    expect(built.preload).not.toContain('FIXTURE_TRAY_TOOLTIP')
  })

  it('bakes the plugin that fills the assistant panel into main and preload', () => {
    expect(`${built.main}\n${built.mainChunks}`).toContain('fixture-panel-owner')
    expect(built.preload).toContain('fixture-panel-owner')
  })

  it('keeps the default entries bundled: sandboxed preload, no framework require in main', () => {
    expect(requires(built.preload)).toEqual(['electron'])
    expect(requires(`${built.main}\n${built.mainChunks}`)).not.toContain('@nuxtbuilder/kit/main')
  })
})
