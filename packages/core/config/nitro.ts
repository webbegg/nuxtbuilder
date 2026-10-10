import { fileURLToPath } from 'node:url'

/**
 * Directory of the Electron Nitro preset. Resolved against this file, not the
 * working directory, so it is right wherever the layer is installed.
 */
export const ELECTRON_PRESET = fileURLToPath(new URL('../presets/electron', import.meta.url))

/**
 * The desktop build (`NUXT_DESKTOP=1`, set by `@nuxtbuilder/electron`'s
 * `build:nuxt`) swaps the default node-server entry for one that exposes
 * `start()`/`close()`.
 */
export function desktopNitroConfig(env: Record<string, string | undefined>): { preset?: string } {
  return env.NUXT_DESKTOP === '1' ? { preset: ELECTRON_PRESET } : {}
}
