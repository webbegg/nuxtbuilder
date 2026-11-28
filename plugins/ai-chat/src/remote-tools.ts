// The remote MCP servers in a turn (kit ADR 0014): their SDK config, and the permission that asks
// the user before each of their tools, unless the user put it on the server's read-only list. A
// server's own `readOnlyHint` is not trusted: the server sets it.
import type { CanUseTool, McpHttpServerConfig } from '@anthropic-ai/claude-agent-sdk'
import { APP_SERVER } from './app-tools'
import type { RemoteServer } from './remote-servers'

/** A saved server with its URL and header values, read from the secrets for one turn. */
export interface RemoteServerConnection {
  server: RemoteServer
  url: string
  headers: Record<string, string>
}

/** The SDK's `mcpServers` entries of `connections`: one HTTP server each, under its name. */
export function remoteMcpServers(
  connections: readonly RemoteServerConnection[]
): Record<string, McpHttpServerConfig> {
  return Object.fromEntries(
    connections.map(({ server, url, headers }) => [
      server.name,
      {
        type: 'http' as const,
        url,
        ...(Object.keys(headers).length > 0 && { headers: { ...headers } })
      }
    ])
  )
}

const MCP_TOOL = /^mcp__([a-z][a-z0-9-]*)__(.+)$/

/** The server and tool a remote tool's name (`mcp__<server>__<tool>`) names; `undefined` for any other. */
export function remoteToolOf(toolName: string): { server: string; tool: string } | undefined {
  const match = MCP_TOOL.exec(toolName)
  if (!match || match[1] === APP_SERVER) return undefined
  return { server: match[1]!, tool: match[2]! }
}

/**
 * The SDK's `canUseTool` for a turn with the remote `servers`. A tool of a saved server runs when
 * the user put it on that server's read-only list, and goes to `ask` (the approval card)
 * otherwise. A tool of a server that is not saved is denied. Every other tool goes to `fallback`.
 */
export function withRemoteTools(
  servers: readonly RemoteServer[],
  ask: CanUseTool,
  fallback: CanUseTool
): CanUseTool {
  const byName = new Map(servers.map((server) => [server.name, server]))
  return async (toolName, input, options) => {
    const remote = remoteToolOf(toolName)
    if (!remote) return fallback(toolName, input, options)
    const server = byName.get(remote.server)
    if (!server) return { behavior: 'deny', message: 'This chat has no such server.' }
    if (server.readOnlyTools.includes(remote.tool)) return { behavior: 'allow', updatedInput: input }
    return ask(toolName, input, { ...options, title: `Claude wants to use ${remote.tool} (${server.name})` })
  }
}
