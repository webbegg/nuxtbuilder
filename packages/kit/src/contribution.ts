import { isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { HookResult, Nuxt } from '@nuxt/schema'
import { assertChannels } from './namespace'
import type { DesktopMainContribution, DesktopPluginMain } from './types'

declare module '@nuxt/schema' {
  interface NuxtHooks {
    /**
     * Called by the framework's collector. Plugins push their main-process
     * contribution onto `contributions`; the collector then generates the
     * manifest the Electron build imports.
     */
    'desktop:main-contributions': (contributions: DesktopMainContribution[]) => HookResult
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

/** Declares the contribution to the collector through the typed hook. */
export function registerMainContribution(
  nuxt: Pick<Nuxt, 'hook'>,
  contribution: DesktopMainContribution
): void {
  nuxt.hook('desktop:main-contributions', (contributions) => {
    contributions.push(contribution)
  })
}
