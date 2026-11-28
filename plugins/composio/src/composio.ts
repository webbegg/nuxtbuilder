// Third-party connections through Composio (kit ADR 0014): the channels, what Settings and the
// app's pages see, and the checks on what they send. Shared by the main module and the renderer,
// so it stays free of Nuxt and Electron imports. The user's Composio key is a secret: it goes to
// the main module once and is never read back.

/** Composio's REST API (v3.1); the plugin calls nothing else, besides opening its Connect Links. */
export const COMPOSIO_API = 'https://backend.composio.dev/api/v3.1'

/** Where the user makes a key: Composio's dashboard (Project → Settings → API Keys). */
export const KEYS_PAGE = 'https://dashboard.composio.dev'

export const COMPOSIO_CHANNELS = {
  /** Answers the `ComposioConnection`. */
  connection: 'plugin:composio:connection',
  /** Checks the key it is given with Composio and keeps it; answers the `ComposioConnection`. */
  setKey: 'plugin:composio:set-key',
  /** Forgets the key; answers the `ComposioConnection`. */
  removeKey: 'plugin:composio:remove-key',
  /** Answers the user's `ComposioAccount`s; none without a key. */
  accounts: 'plugin:composio:accounts',
  /** Opens Composio's Connect Link for the toolkit it is given in the browser; answers `{ accountId }`. */
  connect: 'plugin:composio:connect',
  /** Removes the user's connected account of the id it is given. */
  disconnect: 'plugin:composio:disconnect',
  /** Answers the tools the user said only read. */
  readOnlyTools: 'plugin:composio:read-only-tools',
  /** Saves the read-only tools it is given; answers them. */
  setReadOnlyTools: 'plugin:composio:set-read-only-tools',
  /** Answers the `ComposioToolSearch` for the words it is given. */
  searchTools: 'plugin:composio:search-tools',
  /** Runs a `ComposioToolCall` whose tool is on the read-only list; answers what the tool answered. */
  read: 'plugin:composio:read'
} as const

/** Whether the user set a Composio key. */
export type ComposioConnection = { status: 'none' } | { status: 'connected' }

/** One of the user's connected accounts, without its state (which can hold credentials). */
export interface ComposioAccount {
  id: string
  /** The toolkit's slug, such as `linear`. */
  toolkit: string
  /** The account's alias, or Composio's short name for it. */
  label: string
  /** Composio's status, such as `ACTIVE` or `INITIATED` (the link was opened, not finished). */
  status: string
}

/** A tool `search-tools` found. */
export interface ComposioTool {
  /** Its slug, such as `LINEAR_LIST_LINEAR_ISSUES`. */
  slug: string
  toolkit: string
  description: string
  /** The JSON Schema of its `arguments`, when Composio gave it. */
  input?: unknown
  /** Whether the user put it on the read-only list, so `read` runs it without asking. */
  onReadOnlyList: boolean
}

/** What `search-tools` answers. */
export interface ComposioToolSearch {
  tools: ComposioTool[]
  /** The apps the tools belong to, and whether the user connected each one. */
  apps: Array<{ toolkit: string; connected: boolean }>
}

/** A tool to run, with its arguments, and optionally which connected account to run it as. */
export interface ComposioToolCall {
  tool: string
  arguments: Record<string, unknown>
  account?: string
}

const MAX_KEY_LENGTH = 256

/** The most tools on the read-only list. */
export const MAX_READ_ONLY_TOOLS = 300

/** A Composio toolkit slug, such as `linear` or `google_calendar`. */
export const TOOLKIT_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** A Composio tool slug, such as `LINEAR_LIST_LINEAR_ISSUES`. */
export const TOOL_PATTERN = /^[A-Z][A-Z0-9_]{0,127}$/

/** Why `value` is not a key to keep, or `undefined`. It never repeats the key. */
export function keyProblem(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return 'Paste your Composio API key.'
  const key = value.trim()
  if (key.length > MAX_KEY_LENGTH) return `The key is too long (at most ${MAX_KEY_LENGTH} characters).`
  if (/\s/.test(key)) return 'The key cannot hold spaces.'
  // A user key reaches every project its owner can; a consumer key is for MCP only.
  if (/^(uak|ck)_/.test(key)) return 'Paste a project API key, made in the project\'s Settings → API Keys.'
  return undefined
}

/** Why `value` is not a toolkit to connect, or `undefined`. */
export function toolkitProblem(value: unknown): string | undefined {
  if (typeof value === 'string' && TOOLKIT_PATTERN.test(value)) return undefined
  return 'Name the app as Composio does, in lower case, such as linear or google_calendar.'
}

/** Why `value` is not a read-only list, or `undefined`. */
export function readOnlyToolsProblem(value: unknown): string | undefined {
  if (
    Array.isArray(value) &&
    value.length <= MAX_READ_ONLY_TOOLS &&
    value.every((tool) => typeof tool === 'string' && TOOL_PATTERN.test(tool))
  ) {
    return undefined
  }
  return `The read-only tools must be at most ${MAX_READ_ONLY_TOOLS} Composio tool slugs, such as LINEAR_LIST_LINEAR_ISSUES.`
}

/** The tool slugs in Settings' text: split by commas, spaces or lines, in capitals, once each. */
export function readOnlyToolsFromText(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,]+/)
        .filter((tool) => tool !== '')
        .map((tool) => tool.toUpperCase())
    )
  ]
}
