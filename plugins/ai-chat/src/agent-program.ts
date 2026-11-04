// The Claude Agent SDK's program: the native `claude` binary each turn runs as a child process.
// The SDK looks for it next to its own file, which fails once the SDK is bundled into the app's
// `out/main` (development) or packed into the asar (a packaged app). So the plugin finds it
// itself: the packaged app ships it unpacked in its resources (see `packaging.ts`), and in
// development it is the one the SDK's per-platform package installed.
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import type { AgentQuery } from './engine'

/** This plugin's package: the host packaging preset ships its files under its name. */
export const PLUGIN_PACKAGE = '@nuxtbuilder/plugin-ai-chat'

const SDK_PACKAGE = '@anthropic-ai/claude-agent-sdk'

/** The program's file name on `platform`. */
export const agentProgramName = (platform: string): string =>
  platform === 'win32' ? 'claude.exe' : 'claude'

/** Where a running process is and where it looks for the agent program. */
export interface AgentProgramLookup {
  /** The packaged app's resources folder (Electron's `process.resourcesPath`). */
  resourcesPath?: string
  platform?: string
  arch?: string
  /** The file URL resolution starts from; the plugin's code (bundled or not) by default. */
  from?: string
}

/**
 * The installed program of the SDK's package for `platform`-`arch`, resolved through this
 * plugin's package (so from the app's bundle too, where the app links the plugin), then
 * the SDK; `undefined` when that package is not installed.
 */
export function installedAgentProgram({
  platform = process.platform,
  arch = process.arch,
  from = import.meta.url
}: Omit<AgentProgramLookup, 'resourcesPath'> = {}): string | undefined {
  const program = `${SDK_PACKAGE}-${platform}-${arch}/${agentProgramName(platform)}`
  try {
    const plugin = createRequire(from).resolve(PLUGIN_PACKAGE)
    const sdk = createRequire(plugin).resolve(SDK_PACKAGE)
    return createRequire(sdk).resolve(program)
  } catch {
    return undefined
  }
}

/**
 * The program a turn starts: the packaged app's unpacked copy in
 * `<resources>/plugins/@nuxtbuilder/plugin-ai-chat/`, else the installed one. `undefined`
 * when there is neither, which leaves the SDK's own lookup (and its error) in place.
 */
export function agentProgramPath({
  resourcesPath = (process as { resourcesPath?: string }).resourcesPath,
  platform = process.platform,
  arch = process.arch,
  from
}: AgentProgramLookup = {}): string | undefined {
  if (resourcesPath !== undefined) {
    const packaged = join(resourcesPath, 'plugins', PLUGIN_PACKAGE, agentProgramName(platform))
    if (existsSync(packaged)) return packaged
  }
  return installedAgentProgram({ platform, arch, from })
}

/**
 * `query`, with each turn's agent started from `program()` unless the options already name a
 * program; when `program()` finds none, the SDK's default applies.
 */
export const withAgentProgram =
  (query: AgentQuery, program: () => string | undefined): AgentQuery =>
  (params) => {
    const pathToClaudeCodeExecutable = params.options.pathToClaudeCodeExecutable ?? program()
    return query(
      pathToClaudeCodeExecutable === undefined
        ? params
        : { ...params, options: { ...params.options, pathToClaudeCodeExecutable } }
    )
  }
