import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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
    `import register0 from ${JSON.stringify(pluginEntry)}\n` +
      `export default [{ id: 'fixture', channels: ['plugin:fixture:ping'], register: register0 }]\n`
  )
  writeFileSync(
    join(generated, 'channels.mjs'),
    `export default Object.freeze(['plugin:fixture:ping'])\n`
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
  main: string
  preload: string
  output: string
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
          `  preload: { resolve: { alias: { '#desktop/channels': a['#desktop/channels'] } } }\n` +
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
  return {
    main: readFileSync(join(out, 'out', 'main', file), 'utf8'),
    preload: readFileSync(join(out, 'out', 'preload', file), 'utf8'),
    output
  }
}

const requires = (source: string): string[] =>
  [...source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1])

describe('electron-vite build with a plugin contribution', () => {
  let built: ReturnType<typeof build>
  beforeAll(() => {
    built = build({ cwd: electronRoot, appRoot: fixtureApp(), useFactory: true })
  }, 120_000)

  it('bundles the plugin entry and @nuxtbuilder/kit/main into the main bundle', () => {
    expect(built.main).toContain('FIXTURE_PLUGIN_PONG')
    expect(built.main).toContain('plugin:fixture:ping')
    expect(built.main).not.toMatch(/(?:require|import)\([^)]*@nuxtbuilder/)
  })

  it('inlines the channel allowlist into the preload', () => {
    expect(built.preload).toContain('plugin:fixture:ping')
    expect(built.preload).not.toContain('FIXTURE_PLUGIN_PONG')
  })

  it('keeps the sandboxed preload free of any require but electron', () => {
    expect(requires(built.preload)).toEqual(['electron'])
  })
})

describe('a project that lists @nuxtbuilder packages in dependencies', () => {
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

  it('externalizes them by default, which would break the packaged main bundle', () => {
    const { main } = build({ cwd: project(), appRoot: fixtureApp(), useFactory: false })
    expect(requires(main)).toContain('@nuxtbuilder/kit/main')
  }, 120_000)

  it('bundles them when the config comes from defineDesktopConfig', () => {
    const { main } = build({
      cwd: project(),
      appRoot: fixtureApp(),
      useFactory: true,
      ownEntries: true
    })
    expect(requires(main)).not.toContain('@nuxtbuilder/kit/main')
    expect(main).toContain('FIXTURE_PLUGIN_PONG')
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
