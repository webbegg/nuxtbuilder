/** The framework environment variable listing the plugin ids that get their development seed. */
export const DEV_SEED_ENV = 'NUXTBUILDER_DEV_SEED'

export interface DevSeedOptions {
  /** Electron's `app.isPackaged`: a packaged app never seeds. */
  isPackaged: boolean
  env: Readonly<Record<string, string | undefined>>
}

/**
 * Whether plugin `pluginId` gets its development seed (`DesktopMainContext.devSeed`): its
 * id is listed in the comma-separated `NUXTBUILDER_DEV_SEED`, such as
 * `NUXTBUILDER_DEV_SEED=google-calendar,hello`, and the app is not packaged.
 */
export function devSeedFor({ isPackaged, env }: DevSeedOptions): (pluginId: string) => boolean {
  const listed = new Set(
    isPackaged
      ? []
      : (env[DEV_SEED_ENV] ?? '')
          .split(',')
          .map((id) => id.trim())
          .filter((id) => id !== '')
  )
  return (pluginId) => listed.has(pluginId)
}
