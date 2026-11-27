import { statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { HookResult, Nuxt } from '@nuxt/schema'
import { assertChannels } from './namespace'
import type {
  DesktopAppMain,
  DesktopAssistantPanel,
  DesktopMainContribution,
  DesktopNavItem,
  DesktopPluginMain,
  DesktopSettingsPage,
  DesktopSettingsSection
} from './types'

declare module '@nuxt/schema' {
  interface NuxtHooks {
    /**
     * Called by the framework's collector. Plugins push their main-process
     * contribution onto `contributions`; the collector then generates the
     * manifest the Electron build imports.
     */
    'desktop:main-contributions': (contributions: DesktopMainContribution[]) => HookResult
    /**
     * Called by the framework's collector. Plugins push an absolute directory
     * onto `sources`; the collector writes one Tailwind `@source` per entry so
     * utility classes used only inside a plugin reach the built CSS.
     */
    'desktop:tailwind-sources': (sources: string[]) => HookResult
    /**
     * Called by the framework's collector. Plugins push the components they add to
     * Settings → General; the collector generates the list the page renders.
     */
    'desktop:general-settings-sections': (sections: DesktopSettingsSection[]) => HookResult
    /**
     * Called by the framework's collector. Plugins push their sidebar entries; the
     * collector generates the list the sidebar and the command palette render.
     */
    'desktop:nav-items': (items: DesktopNavItem[]) => HookResult
    /**
     * Called by the framework's collector. A plugin pushes the app's assistant panel
     * (`ctx.addAssistantPanel`); the collector allows one and generates what the shell renders.
     */
    'desktop:assistant-panels': (panels: DesktopAssistantPanel[]) => HookResult

    /**
     * Called by the framework's collector. Plugins push their own Settings section
     * (`ctx.addSettingsPage`); the collector generates the list the Settings modal, the command
     * palette and Settings deep links read.
     */
    'desktop:settings-pages': (pages: DesktopSettingsPage[]) => HookResult

    /**
     * Called by the framework's collector. Every plugin pushes its id, main code or not; the host
     * then knows which pages are a plugin's (`/<id>` and below) and which are the app's own.
     */
    'desktop:plugins': (ids: string[]) => HookResult
  }
}

/**
 * Validates a plugin's `main` option and turns it into a contribution with an
 * absolute entry path. Throws at definition time, naming the plugin.
 */
export function resolveMainContribution(
  id: string,
  main: DesktopPluginMain,
  url?: string
): DesktopMainContribution {
  if (typeof main.entry !== 'string' || main.entry === '') {
    throw new Error(`Plugin "${id}": main.entry must be a non-empty path.`)
  }
  assertChannels(id, main.channels)

  let entry = main.entry
  if (!isAbsolute(entry)) {
    if (!url) {
      throw new Error(
        `Plugin "${id}": main.entry "${entry}" is relative; pass an absolute path or set meta.url (import.meta.url).`
      )
    }
    entry = fileURLToPath(new URL(entry, url))
  }
  return { id, entry, channels: [...main.channels] }
}

/** The id the app's own main code runs as (`desktop.main`, ADR 0013). */
export const APP_MAIN_ID = 'app'

/**
 * The app's `desktop.main` as a contribution with id `app` and an absolute entry. Throws when the
 * entry is not a file under `rootDir`'s path or a channel is not `plugin:app:<name>`.
 */
export function resolveAppMain(rootDir: string, main: DesktopAppMain): DesktopMainContribution {
  const { entry, channels = [] } = main ?? ({} as DesktopAppMain)
  if (typeof entry !== 'string' || entry === '') {
    throw new Error('desktop.main.entry must be a path to a module, such as "./desktop/main.ts".')
  }
  const path = resolve(rootDir, entry)
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`desktop.main.entry ${JSON.stringify(entry)} is not a file (looked for ${path}).`)
  }
  try {
    assertChannels(APP_MAIN_ID, channels)
  } catch (error) {
    throw new Error(`desktop.main.channels: ${(error as Error).message}`, { cause: error })
  }
  return { id: APP_MAIN_ID, entry: path, channels: [...channels] }
}

/** Declares the contribution to the collector through the typed hook. */
export function registerMainContribution(
  nuxt: Pick<Nuxt, 'hook'>,
  contribution: DesktopMainContribution
): void {
  nuxt.hook('desktop:main-contributions', (contributions) => {
    contributions.push(contribution)
  })
}

/**
 * Declares a directory Tailwind must scan for utility classes. Tailwind v4 only
 * scans declared sources, and a plugin lives outside the app's layers.
 */
export function registerTailwindSource(nuxt: Pick<Nuxt, 'hook'>, dir: string): void {
  nuxt.hook('desktop:tailwind-sources', (sources) => {
    sources.push(dir)
  })
}

/**
 * Adds a plugin's `runtime` directory (its pages and components) to the app's typecheck: Nuxt only
 * includes the app's own layers, and these files need the app's generated types. Its Nitro code
 * (`runtime/server`) stays out of this client config, as Nuxt does for modules. A plugin installed
 * from `node_modules` stays out too: Nuxt excludes that directory.
 */
export function registerRuntimeTypes(nuxt: Pick<Nuxt, 'hook' | 'options'>, dir: string): void {
  nuxt.hook('prepare:types', ({ tsConfig }) => {
    // Paths in the generated tsconfig are relative to the build directory, in POSIX form.
    const runtime = relative(nuxt.options.buildDir, join(dir, 'runtime')).split('\\').join('/')
    const add = (list: string[], ...paths: string[]): void => {
      for (const path of paths) if (!list.includes(path)) list.push(path)
    }
    add((tsConfig.include ??= []), `${runtime}/**/*`, `${runtime}/**/*.vue`)
    add((tsConfig.exclude ??= []), `${runtime}/server`)
  })
}

/** Declares a plugin by its id. */
export function registerPlugin(nuxt: Pick<Nuxt, 'hook'>, id: string): void {
  nuxt.hook('desktop:plugins', (ids) => {
    ids.push(id)
  })
}

/** Declares a sidebar entry. */
export function registerNavItem(nuxt: Pick<Nuxt, 'hook'>, item: DesktopNavItem): void {
  nuxt.hook('desktop:nav-items', (items) => {
    items.push(item)
  })
}

/** Declares the app's assistant panel. */
export function registerAssistantPanel(nuxt: Pick<Nuxt, 'hook'>, panel: DesktopAssistantPanel): void {
  nuxt.hook('desktop:assistant-panels', (panels) => {
    panels.push(panel)
  })
}

/** Declares a plugin's own section of the Settings modal. */
export function registerSettingsPage(nuxt: Pick<Nuxt, 'hook'>, page: DesktopSettingsPage): void {
  nuxt.hook('desktop:settings-pages', (pages) => {
    pages.push(page)
  })
}

/** Declares a section of the General section of the Settings modal. */
export function registerGeneralSettingsSection(
  nuxt: Pick<Nuxt, 'hook'>,
  section: DesktopSettingsSection
): void {
  nuxt.hook('desktop:general-settings-sections', (sections) => {
    sections.push(section)
  })
}
