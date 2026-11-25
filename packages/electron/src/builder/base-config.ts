// The base electron-builder config of a NuxtBuilder app. An app's `electron-builder.yml`
// extends it and keeps only its identity:
//
//   extends: node_modules/@nuxtbuilder/electron/src/builder/base-config.ts
//   appId: com.acme.notes
//   productName: Notes
//
// electron-builder loads a TypeScript config through jiti and calls (and awaits) a
// default-exported function with the request, whose `projectDir` is the app folder. It merges the
// app's file over this one: objects deeply, `files` by concatenation; any other list the app sets
// replaces this one's.
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { generatedDir } from '../vite/config.mts'

/** What electron-builder passes to a config function. */
export interface BuilderConfigRequest {
  /** The app folder electron-builder packages. */
  projectDir: string
}

/** The part of the electron-builder configuration this base sets. */
export interface BaseBuilderConfig {
  directories: { output: string; buildResources: string }
  files: string[]
  extraResources: Array<{ from: string; to: string; filter?: string[] }>
  [key: string]: unknown
}

/** The files the host loads from the app's own folder, listed by `@nuxtbuilder/core`. */
function readPackagedFiles(projectDir: string): string[] {
  const file = join(generatedDir(projectDir), 'packaged-files.json')
  if (!existsSync(file)) {
    throw new Error(
      `Cannot find ${file}. Run \`nuxt prepare\` (or \`nuxt build\`) in ${projectDir} first.`
    )
  }
  return JSON.parse(readFileSync(file, 'utf8')) as string[]
}

/** What a plugin's packaging hook is called with: the machine the app is packaged on. */
export interface PackagingTarget {
  platform: NodeJS.Platform
  arch: string
}

/** A file or folder a plugin ships unpacked: `from` (absolute) is copied to `to`. */
export interface PackagedResource {
  from: string
  /** Relative to the plugin's folder in the app's resources, `plugins/<package name>/`. */
  to: string
}

/**
 * A plugin's packaging hook: the default export of the module its package.json names in
 * `nuxtbuilder.packaging`. The files it returns ship outside the asar, in
 * `<resources>/plugins/<package name>/<to>`, where the plugin's main code finds them through
 * `process.resourcesPath`: programs it spawns, for example, which cannot run from the asar.
 */
export type PluginPackaging = (
  target: PackagingTarget
) => PackagedResource[] | Promise<PackagedResource[]>

/** The packages the app lists in its package.json, of any kind. */
function listedPackages(projectDir: string): string[] {
  const file = join(projectDir, 'package.json')
  if (!existsSync(file)) return []
  const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  const names = ['dependencies', 'devDependencies', 'optionalDependencies'].flatMap((field) =>
    Object.keys((manifest[field] as Record<string, string> | undefined) ?? {})
  )
  return [...new Set(names)]
}

function isPackagedResource(value: unknown): value is PackagedResource {
  if (typeof value !== 'object' || value === null) return false
  const { from, to } = value as Record<string, unknown>
  if (typeof from !== 'string' || typeof to !== 'string' || !isAbsolute(from)) return false
  const inside = normalize(to)
  return !isAbsolute(inside) && inside !== '.' && inside !== '..' && !inside.startsWith(`..${sep}`)
}

/**
 * The files the app's plugins ship unpacked: for every installed package the app lists that
 * names a packaging hook (package.json `nuxtbuilder.packaging`), what the hook returns for this
 * machine, placed under `plugins/<package name>/` in the resources.
 */
async function pluginResources(
  projectDir: string,
  target: PackagingTarget
): Promise<Array<{ from: string; to: string }>> {
  const resources: Array<{ from: string; to: string }> = []
  for (const name of listedPackages(projectDir)) {
    const root = join(projectDir, 'node_modules', ...name.split('/'))
    const manifest = join(root, 'package.json')
    if (!existsSync(manifest)) continue
    const hook = (
      JSON.parse(readFileSync(manifest, 'utf8')) as { nuxtbuilder?: { packaging?: unknown } }
    ).nuxtbuilder?.packaging
    if (typeof hook !== 'string') continue
    const packaging = (
      (await import(pathToFileURL(join(root, hook)).href)) as {
        default: PluginPackaging
      }
    ).default
    for (const resource of await packaging(target)) {
      if (!isPackagedResource(resource)) {
        throw new Error(
          `The packaging hook of "${name}" returned an invalid file: ` +
            `{ from: ${JSON.stringify((resource as { from?: unknown })?.from)}, ` +
            `to: ${JSON.stringify((resource as { to?: unknown })?.to)} }. ` +
            '`from` must be an absolute path and `to` a relative path inside the plugin folder.'
        )
      }
      resources.push({
        from: resource.from,
        to: join('plugins', ...name.split('/'), normalize(resource.to))
      })
    }
  }
  return resources
}

/**
 * The app's deep-link scheme (`desktop.protocol`), from the app config `nuxt prepare` writes;
 * `undefined` when it sets none. Checked when the app built.
 */
async function readProtocol(projectDir: string): Promise<string | undefined> {
  const file = join(generatedDir(projectDir), 'app-config.mjs')
  if (!existsSync(file)) return undefined
  const { default: config } = (await import(pathToFileURL(file).href)) as {
    default: { protocol?: string }
  }
  return config.protocol
}

export default async function baseConfig({
  projectDir
}: BuilderConfigRequest): Promise<BaseBuilderConfig> {
  const packagedFiles = readPackagedFiles(projectDir)
  const protocol = await readProtocol(projectDir)
  const resources = await pluginResources(projectDir, {
    platform: process.platform,
    arch: process.arch
  })
  return {
    // `dist/` holds the packaged app; `build/` holds the app's icons (icon.icns, icon.ico,
    // icon.png) and macOS entitlements, which electron-builder finds there by name.
    directories: { output: 'dist', buildResources: 'build' },
    // The asar holds only the electron-vite output (and package.json, which electron-builder
    // always adds), plus the files the host loads from the app folder at runtime: the tray icon
    // set in nuxt.config `desktop.tray`.
    files: ['out/**', ...packagedFiles],
    // The Nuxt app ships outside the asar, as resources/nuxt: the host starts the bundled
    // server from resources/nuxt/server/index.mjs (see resolveNuxtEntry in main/nuxt-server.ts).
    // So do the files the plugins' packaging hooks name, as resources/plugins/<package name>/.
    extraResources: [{ from: '.output', to: 'nuxt', filter: ['**/*'] }, ...resources],
    nsis: {
      artifactName: '${productName}-${version}-setup.${ext}',
      shortcutName: '${productName}',
      uninstallDisplayName: '${productName}',
      createDesktopShortcut: 'always'
    },
    mac: {
      entitlementsInherit: 'build/entitlements.mac.plist',
      extendInfo: [
        { NSCameraUsageDescription: "Application requests access to the device's camera." },
        { NSMicrophoneUsageDescription: "Application requests access to the device's microphone." },
        {
          NSDocumentsFolderUsageDescription:
            "Application requests access to the user's Documents folder."
        },
        {
          NSDownloadsFolderUsageDescription:
            "Application requests access to the user's Downloads folder."
        }
      ],
      notarize: false
    },
    dmg: { artifactName: '${productName}-${version}.${ext}' },
    linux: { target: ['AppImage'], maintainer: 'electronjs.org', category: 'Utility' },
    appImage: { artifactName: '${productName}-${version}.${ext}' },
    npmRebuild: false,
    // The system opens the app's deep links with it: the Info.plist URL types on macOS, the
    // registry on Windows (NSIS), the desktop file's MIME type on Linux.
    ...(protocol !== undefined && { protocols: [{ name: protocol, schemes: [protocol] }] })
  }
}
