// The packaging hook the host packaging preset of `@nuxtbuilder/electron` calls when it packages
// an app with this plugin (package.json `nuxtbuilder.packaging`). It ships the Claude Agent SDK's
// program unpacked, outside the asar, where `agentProgramPath` finds it at runtime:
// `<resources>/plugins/@nuxtbuilder/plugin-ai-chat/claude` (`claude.exe` on Windows).
import { agentProgramName, installedAgentProgram } from './agent-program'

/** The machine the app is packaged for. */
export interface PackagingTarget {
  platform: string
  arch: string
}

/** A file the packaged app ships unpacked: `from` (absolute) is copied to `to`. */
export interface PackagedResource {
  from: string
  to: string
}

export default function packaging({ platform, arch }: PackagingTarget): PackagedResource[] {
  const from = installedAgentProgram({ platform, arch })
  if (from === undefined) {
    throw new Error(
      `Plugin "ai-chat" cannot package the Claude Agent SDK program for ${platform}-${arch}: ` +
        `@anthropic-ai/claude-agent-sdk-${platform}-${arch} is not installed. ` +
        "Install the app's dependencies on that platform (with optional dependencies)."
    )
  }
  return [{ from, to: agentProgramName(platform) }]
}
