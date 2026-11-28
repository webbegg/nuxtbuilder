// The remote MCP servers the user adds in Settings → Claude (kit ADR 0014): what Settings sees, the
// channels that change them, and the checks on what the renderer sends. Shared by the main module
// and the renderer, so it stays free of Nuxt and Electron imports. A server's URL and header values
// are secrets (some providers, such as Composio, put a session or key in the URL): they go to the
// main module once and are never read back. Settings sees only the URL's origin and the headers'
// names.

export const REMOTE_SERVER_CHANNELS = {
  /** Answers the saved `RemoteServer`s. */
  list: 'plugin:ai-chat:remote-servers',
  /** Saves the `RemoteServerSave` it is given, replacing the server of the same name; answers the list. */
  save: 'plugin:ai-chat:save-remote-server',
  /** Removes the server of the name it is given, if any; answers the list. */
  remove: 'plugin:ai-chat:remove-remote-server'
} as const

/** A saved remote MCP server, as storage keeps it and Settings sees it. It never holds a secret. */
export interface RemoteServer {
  /** Its name in tool names (`mcp__<name>__<tool>`). */
  name: string
  /** The origin of its URL, such as `https://mcp.example.com`; the URL itself is a secret. */
  origin: string
  /** The tools the user said only read: they run without an approval card. */
  readOnlyTools: string[]
  /** The names of the headers sent with each request; their values are secrets. */
  headerNames: string[]
}

/**
 * A server as Settings sends it to be saved. Without `url` or `headers`, the saved ones are kept;
 * a new server needs a `url`.
 */
export interface RemoteServerSave {
  name: string
  /** Its streamable HTTP endpoint. */
  url?: string
  readOnlyTools: string[]
  headers?: Record<string, string>
}

/** The most servers the user can save. */
export const MAX_REMOTE_SERVERS = 20

/** The name the app's own server has (`app-tools.ts`): no remote server may take it. */
const RESERVED_NAME = 'app'

/** A server's name: lower case, digits and dashes, so it never holds the `__` of tool names. */
const NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/

const MAX_URL_LENGTH = 2048
const MAX_HEADERS = 10
const HEADER_NAME_PATTERN = /^[A-Za-z0-9-]{1,64}$/
/** Printable ASCII, spaces included, as in `Bearer <token>`. */
const HEADER_VALUE_PATTERN = /^[\x20-\x7E]{1,4096}$/
const MAX_READ_ONLY_TOOLS = 200
/** A tool's name as the SDK writes it in `mcp__<server>__<tool>`, where any other character is `_`. */
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/** Hosts that are this computer, where plain HTTP never leaves the machine. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function nameProblem(name: unknown): string | undefined {
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
    return 'The server name must start with a letter and hold only lower-case letters, digits and dashes (at most 32).'
  }
  if (name === RESERVED_NAME) return `The server name "${RESERVED_NAME}" is the app's own.`
  return undefined
}

function urlProblem(url: unknown): string | undefined {
  if (typeof url !== 'string') return 'The server URL must be text.'
  if (url.length > MAX_URL_LENGTH) return `The server URL is too long (at most ${MAX_URL_LENGTH} characters).`
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return 'The server URL is not a valid URL.'
  }
  const local = parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname)
  if (parsed.protocol !== 'https:' && !local) {
    return 'The server URL must use HTTPS (plain HTTP only on this computer).'
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return 'Put the sign-in in a header, not in the server URL.'
  }
  return undefined
}

/** The origin of a URL that passed `urlProblem`, such as `https://mcp.example.com`. */
export const originOf = (url: string): string => new URL(url).origin

/** Why `origin` is not the origin of an acceptable URL, or `undefined`. */
function originProblem(origin: unknown): string | undefined {
  if (typeof origin !== 'string') return 'The server origin must be text.'
  return urlProblem(origin) ?? (originOf(origin) === origin ? undefined : 'Not an origin.')
}

/** Why `tools` is not a read-only list, or `undefined`. */
function readOnlyProblem(tools: unknown): string | undefined {
  if (
    !Array.isArray(tools) ||
    tools.length > MAX_READ_ONLY_TOOLS ||
    !tools.every((tool) => typeof tool === 'string' && TOOL_NAME_PATTERN.test(tool))
  ) {
    return `The read-only tools must be a list of at most ${MAX_READ_ONLY_TOOLS} tool names.`
  }
  return undefined
}

/** Why `headers` are not acceptable, or `undefined`. The reason never repeats a value. */
function headersProblem(headers: unknown): string | undefined {
  if (headers === undefined) return undefined
  if (!isRecord(headers)) return 'The headers must be names with their values.'
  const entries = Object.entries(headers)
  if (entries.length > MAX_HEADERS) return `A server takes at most ${MAX_HEADERS} headers.`
  for (const [name, value] of entries) {
    if (!HEADER_NAME_PATTERN.test(name)) return 'A header name can only hold letters, digits and dashes.'
    if (typeof value !== 'string' || !HEADER_VALUE_PATTERN.test(value)) {
      return `The header "${name}" must be printable text on one line.`
    }
  }
  return undefined
}

/**
 * Why `value` is not a `RemoteServerSave`, or `undefined` when it is. Every server the renderer
 * sends goes through it before it is saved.
 */
export function remoteServerSaveProblem(value: unknown): string | undefined {
  if (!isRecord(value)) return 'The server must be an object.'
  return (
    nameProblem(value.name) ??
    (value.url === undefined ? undefined : urlProblem(value.url)) ??
    readOnlyProblem(value.readOnlyTools) ??
    headersProblem(value.headers)
  )
}

/** Whether `value` is a well-formed saved `RemoteServer`. */
function isRemoteServer(value: unknown): value is RemoteServer {
  return (
    isRecord(value) &&
    nameProblem(value.name) === undefined &&
    originProblem(value.origin) === undefined &&
    readOnlyProblem(value.readOnlyTools) === undefined &&
    Array.isArray(value.headerNames) &&
    value.headerNames.every((name) => typeof name === 'string' && HEADER_NAME_PATTERN.test(name))
  )
}

/**
 * The servers saved in storage (`stored`), in order. Anything malformed, and a second server of
 * the same name, is left out, so a damaged file never reaches the SDK.
 */
export function remoteServersFrom(stored: unknown): RemoteServer[] {
  if (!Array.isArray(stored)) return []
  const seen = new Set<string>()
  const servers: RemoteServer[] = []
  for (const value of stored) {
    if (!isRemoteServer(value) || seen.has(value.name)) continue
    seen.add(value.name)
    servers.push({
      name: value.name,
      origin: value.origin,
      readOnlyTools: [...value.readOnlyTools],
      headerNames: [...value.headerNames]
    })
  }
  return servers
}

/** The tool names Settings' read-only field holds: split by commas, spaces or lines, once each. */
export function readOnlyToolsFromText(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter((name) => name !== ''))]
}

/**
 * The headers Settings' field holds: one `Name: value` per line, blank lines skipped. Throws for
 * a line with no name or no value; the error never repeats the line, which may be a secret.
 */
export function headersFromText(text: string): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue
    const colon = line.indexOf(':')
    const name = colon > 0 ? line.slice(0, colon).trim() : ''
    const value = colon > 0 ? line.slice(colon + 1).trim() : ''
    if (name === '' || value === '') {
      throw new Error(`Header line ${index + 1} must read "Name: value".`)
    }
    headers[name] = value
  }
  return headers
}

/**
 * `servers` with `server` saved: in place of the one of the same name, or at the end. Throws when
 * that would make more than `MAX_REMOTE_SERVERS`.
 */
export function savedRemoteServers(servers: readonly RemoteServer[], server: RemoteServer): RemoteServer[] {
  const index = servers.findIndex((saved) => saved.name === server.name)
  if (index >= 0) return servers.map((saved, i) => (i === index ? server : saved))
  if (servers.length >= MAX_REMOTE_SERVERS) {
    throw new Error(`You can add at most ${MAX_REMOTE_SERVERS} servers.`)
  }
  return [...servers, server]
}
