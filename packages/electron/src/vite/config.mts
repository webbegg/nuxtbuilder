import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  mergeConfig,
  type MainViteConfig,
  type PreloadViteConfig,
  type UserConfig
} from 'electron-vite'

const FRAMEWORK_SCOPE = '@nuxtbuilder/'

/** This package's main-process entry: apps build it instead of owning their own. */
export const mainEntry = fileURLToPath(new URL('../main/index.ts', import.meta.url))

/** This package's sandboxed preload entry. */
export const preloadEntry = fileURLToPath(new URL('../preload/index.ts', import.meta.url))

/** Directory the `@nuxtbuilder/core` module generates into, inside a Nuxt app. */
export const generatedDir = (appRoot: string): string => resolve(appRoot, '.nuxt', 'desktop')

/** The generated list of plugin main-process contributions. */
export const manifestPath = (appRoot: string): string =>
  join(generatedDir(appRoot), 'main-contributions.mjs')

/** Aliases the main and preload sources import the generated files through. */
export function desktopAliases(appRoot: string): Record<string, string> {
  return {
    '#desktop/main-contributions': manifestPath(appRoot),
    '#desktop/app-config': join(generatedDir(appRoot), 'app-config.mjs'),
    '#desktop/channels': join(generatedDir(appRoot), 'channels.mjs'),
    '#desktop/shell': join(generatedDir(appRoot), 'shell.mjs')
  }
}

/** The packaging config electron-builder reads from the project root. */
const BUILDER_CONFIG = 'electron-builder.yml'

/**
 * The top-level `appId` of the project's `electron-builder.yml`, or `undefined` when the
 * file or the key is missing. Only a top-level scalar is read (an unindented `appId:`
 * line, optionally quoted, with an optional trailing comment), which is how
 * electron-builder expects it.
 */
export function readAppId(projectRoot: string): string | undefined {
  const file = join(projectRoot, BUILDER_CONFIG)
  if (!existsSync(file)) return undefined
  const match = /^appId:[ \t]*(?:"([^"]*)"|'([^']*)'|([^\s#]+))/m.exec(readFileSync(file, 'utf8'))
  const value = match?.[1] ?? match?.[2] ?? match?.[3]
  return value || undefined
}

function resolveAppId(projectRoot: string, appId: string | undefined): string {
  const resolved = appId ?? readAppId(projectRoot)
  if (!resolved) {
    throw new Error(
      `Cannot find the app ID: no top-level \`appId\` in ${BUILDER_CONFIG} in ${projectRoot}. ` +
        `Set it there or pass \`appId\` to defineDesktopConfig.`
    )
  }
  return resolved
}

/** Throws a friendly error when the Nuxt app has not generated its desktop manifest yet. */
export function assertManifestExists(appRoot: string, exists = existsSync): void {
  const path = manifestPath(appRoot)
  if (!exists(path)) {
    throw new Error(
      `Cannot find the generated desktop manifest ${path}. ` +
        `Run \`nuxt prepare\` (or \`nuxt build\`) in ${appRoot} first.`
    )
  }
  // The other generated files the build imports; an older `nuxt prepare` may lack the newer ones.
  for (const file of Object.values(desktopAliases(appRoot))) {
    if (!exists(file)) {
      throw new Error(
        `Cannot find the generated desktop file ${file}. ` +
          `Run \`nuxt prepare\` (or \`nuxt build\`) in ${appRoot} again to regenerate it.`
      )
    }
  }
}

/**
 * Names electron-vite must NOT externalize. electron-vite leaves every package in the
 * project's `dependencies` as a runtime `require`, but the framework packages and plugin
 * entries are TypeScript source that Node cannot load, so they have to be bundled. The
 * result is a list for the `exclude` option of `externalizeDeps`, which only filters
 * the project's own `dependencies`: a plugin's own npm dependencies are not listed
 * there, so they are bundled and ship inside `out/main`.
 */
export function externalizeExclude(
  dependencies: Record<string, string> | undefined,
  bundle: readonly string[] = []
): string[] {
  return Object.keys(dependencies ?? {}).filter(
    (name) => name.startsWith(FRAMEWORK_SCOPE) || bundle.includes(name)
  )
}

function readDependencies(projectRoot: string): Record<string, string> | undefined {
  const file = join(projectRoot, 'package.json')
  if (!existsSync(file)) return undefined
  return (JSON.parse(readFileSync(file, 'utf8')) as { dependencies?: Record<string, string> })
    .dependencies
}

/**
 * Main and preload are always CommonJS with an explicit `.cjs` extension. electron-vite
 * would follow the app package's `"type"`: a `"type": "module"` app (the Nuxt default)
 * would get an ES module preload, which the sandboxed renderer cannot load.
 */
const cjsOutput = {
  format: 'cjs',
  entryFileNames: '[name].cjs',
  chunkFileNames: '[name]-[hash].cjs'
} as const

export interface DefineDesktopConfigOptions {
  /**
   * The Nuxt app whose `.nuxt/desktop` folder holds the generated files. Defaults to
   * `projectRoot`: an app is usually both the Nuxt app and the package electron-vite builds.
   */
  appRoot?: string
  /**
   * The package electron-vite builds (its `package.json` `dependencies` drive
   * externalization). electron-vite reads it from the process working directory, so
   * this defaults to `process.cwd()`.
   */
  projectRoot?: string
  /** Extra packages from `dependencies` to bundle instead of externalizing. */
  bundle?: readonly string[]
  /**
   * The app ID the host registers with the OS. Defaults to the `appId` of the project's
   * `electron-builder.yml`, so packaging and runtime agree.
   */
  appId?: string
  /** Vite config merged over the generated main-process config (e.g. a custom `build.lib.entry`). */
  main?: MainViteConfig
  /** Vite config merged over the generated preload config. */
  preload?: PreloadViteConfig
}

/**
 * electron-vite config for a NuxtBuilder app. There is no renderer build: the window
 * loads the Nuxt app.
 *
 * - `#desktop/main-contributions` and `#desktop/app-config` (main), `#desktop/channels`
 *   (preload) and `#desktop/shell` (both) resolve to the files generated under
 *   `<appRoot>/.nuxt/desktop`. The preload gets only the channel list and the shell's data,
 *   so no plugin main-process code can end up in it.
 * - The main build gets the app's own app ID as `__NUXTBUILDER_APP_ID__`, read from the
 *   project's `electron-builder.yml` unless `appId` is given.
 * - `@nuxtbuilder/*` packages and plugin entries are bundled, not externalized.
 * - Main and preload are emitted as `out/main/index.cjs` and `out/preload/index.cjs`.
 * - Main and preload build this package's own sources (`mainEntry`, `preloadEntry`), so an
 *   app config stays a single call. Override `build.lib.entry` through `main`/`preload`.
 *
 * Fails with a friendly error when the manifest has not been generated yet or when no
 * app ID can be found.
 */
export function defineDesktopConfig({
  projectRoot = process.cwd(),
  appRoot = projectRoot,
  bundle = [],
  appId,
  main = {},
  preload = {}
}: DefineDesktopConfigOptions = {}): UserConfig {
  assertManifestExists(appRoot)
  const resolvedAppId = resolveAppId(projectRoot, appId)
  const aliases = desktopAliases(appRoot)
  const externalizeDeps = {
    exclude: externalizeExclude(readDependencies(projectRoot), bundle)
  }
  return {
    main: mergeConfig(
      {
        resolve: {
          alias: {
            '#desktop/main-contributions': aliases['#desktop/main-contributions'],
            '#desktop/app-config': aliases['#desktop/app-config'],
            '#desktop/shell': aliases['#desktop/shell']
          }
        },
        define: { __NUXTBUILDER_APP_ID__: JSON.stringify(resolvedAppId) },
        build: { lib: { entry: mainEntry }, rollupOptions: { output: cjsOutput }, externalizeDeps }
      },
      main
    ) as MainViteConfig,
    preload: mergeConfig(
      {
        resolve: {
          alias: {
            '#desktop/channels': aliases['#desktop/channels'],
            '#desktop/shell': aliases['#desktop/shell']
          }
        },
        build: {
          lib: { entry: preloadEntry },
          rollupOptions: { output: cjsOutput },
          externalizeDeps
        }
      },
      preload
    ) as PreloadViteConfig
  }
}
