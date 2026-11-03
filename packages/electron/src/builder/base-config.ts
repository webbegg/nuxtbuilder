// The base electron-builder config of a NuxtBuilder app. An app's `electron-builder.yml`
// extends it and keeps only its identity:
//
//   extends: node_modules/@nuxtbuilder/electron/src/builder/base-config.ts
//   appId: com.acme.notes
//   productName: Notes
//
// electron-builder loads a TypeScript config through jiti and calls a default-exported function
// with the request, whose `projectDir` is the app folder. It merges the app's file over this one:
// objects deeply, `files` by concatenation; any other list the app sets replaces this one's.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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
  extraResources: Array<{ from: string; to: string; filter: string[] }>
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

export default function baseConfig({ projectDir }: BuilderConfigRequest): BaseBuilderConfig {
  return {
    // `dist/` holds the packaged app; `build/` holds the app's icons (icon.icns, icon.ico,
    // icon.png) and macOS entitlements, which electron-builder finds there by name.
    directories: { output: 'dist', buildResources: 'build' },
    // The asar holds only the electron-vite output (and package.json, which electron-builder
    // always adds), plus the files the host loads from the app folder at runtime: the tray icon
    // set in nuxt.config `desktop.tray`.
    files: ['out/**', ...readPackagedFiles(projectDir)],
    // The Nuxt app ships outside the asar, as resources/nuxt: the host starts the bundled
    // server from resources/nuxt/server/index.mjs (see resolveNuxtEntry in main/nuxt-server.ts).
    extraResources: [{ from: '.output', to: 'nuxt', filter: ['**/*'] }],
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
    npmRebuild: false
  }
}
