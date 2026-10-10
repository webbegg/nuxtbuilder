import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from 'node:child_process'

// Behind the `nuxtbuilder-build-nuxt` bin. A script keeps the build cross-platform:
// `NUXT_DESKTOP=1 nuxt build` is POSIX-only shell syntax.

export interface NuxtBuildCommand {
  command: string
  args: string[]
  options: { stdio: 'inherit'; shell: boolean; env: NodeJS.ProcessEnv }
}

/**
 * `nuxt build` with the `electron` Nitro preset enabled (`NUXT_DESKTOP=1`, read by
 * `@nuxtbuilder/core`). It runs in the process's working directory, so it builds the app
 * whose package script invoked it; `nuxt` is found on the PATH a package script provides.
 */
export function nuxtBuildCommand({
  platform = process.platform,
  env = process.env
}: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {}): NuxtBuildCommand {
  return {
    command: 'nuxt',
    args: ['build'],
    options: {
      stdio: 'inherit',
      // nuxt is a .cmd shim on Windows, which needs a shell to be resolved.
      shell: platform === 'win32',
      env: { ...env, NUXT_DESKTOP: '1' }
    }
  }
}

export interface RunBuildNuxtOptions {
  spawn?: (
    command: string,
    args: string[],
    options: SpawnSyncOptions
  ) => Pick<SpawnSyncReturns<Buffer>, 'status' | 'error'>
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  log?: { error(message: string): void }
}

/** Runs the build and returns the process exit code (1 when nuxt could not run at all). */
export function runBuildNuxt({
  spawn = spawnSync,
  platform,
  env,
  log = console
}: RunBuildNuxtOptions = {}): number {
  const { command, args, options } = nuxtBuildCommand({ platform, env })
  const result = spawn(command, args, options)
  if (result.error) {
    log.error(
      `Could not run \`${command} ${args.join(' ')}\`: ${result.error.message}. ` +
        'Run nuxtbuilder-build-nuxt from a package script of a Nuxt app that depends on nuxt.'
    )
  }
  return result.status ?? 1
}
