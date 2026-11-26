// How a turn's reply reads in the chat: consecutive tool calls become one group with a summary
// ("Ran 3 commands, read 2 files"), and once the turn ends everything before its final answer
// folds into "Worked for …". Ported from cclient's `src/renderer/src/chat/timeline.js` (its
// reducer half is the conversation's `apply`). Pure: no Vue, Nuxt or Electron imports.
import type { ToolCall, ToolStatus, Turn, TurnItem } from './conversation'
import { SHOW_UI_TOOL, surfaceOf, type Surface } from './a2ui'
import { cardOf, SHOW_CARD_TOOL, type Card } from './card'

/** A tool's name and input: what its label and summary read. */
type ToolLike = Pick<ToolCall, 'name'> & { input?: unknown }

/** A streamed item of the reply: text or thinking. */
type StreamedTurnItem = Extract<TurnItem, { streaming: boolean }>

/**
 * A row of the timeline: a group of consecutive tool calls, an A2UI surface Claude showed (a
 * `show-ui` call, ADR 0012), a card from an older chat (`show-card`, ADR 0011), or one other item.
 */
export type TimelineRow =
  | { type: 'tools'; id: string; tools: ToolCall[]; summary: string }
  | { type: 'card'; id: string; card: Card }
  | { type: 'surface'; id: string; surface: Surface }
  | { type: Exclude<TurnItem['kind'], 'tool'>; id: string; item: Exclude<TurnItem, ToolCall> }

export interface Timeline {
  /** The work before the final answer, folded under its label; `null` when nothing folds. */
  fold: { label: string; rows: TimelineRow[] } | null
  /** The cards and surfaces of the folded work: they never fold, and show between the fold and the answer. */
  cards: TimelineRow[]
  /** The final answer, once the turn has ended with one. */
  final: StreamedTurnItem | null
  /** The rows shown as they are: after the final answer, or all of them when nothing folds. */
  rows: TimelineRow[]
}

/** `13s`, `3m 43s`, `1h 2m`. */
export function formatDuration(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

type Category = 'command' | 'read' | 'edit' | 'search' | 'web' | 'other'

// Claude Code's tool names; any other tool counts as `other`.
const TOOL_CATEGORIES: Record<string, Category | undefined> = {
  Bash: 'command',
  BashOutput: 'command',
  Read: 'read',
  NotebookRead: 'read',
  Edit: 'edit',
  MultiEdit: 'edit',
  Write: 'edit',
  NotebookEdit: 'edit',
  Glob: 'search',
  Grep: 'search',
  WebFetch: 'web',
  WebSearch: 'web'
}

const CATEGORY_PHRASES: Record<Category, [verb: string, one: string, many: string]> = {
  command: ['ran', 'command', 'commands'],
  read: ['read', 'file', 'files'],
  edit: ['changed', 'file', 'files'],
  search: ['searched code', 'time', 'times'],
  web: ['fetched', 'page', 'pages'],
  other: ['used', 'tool', 'tools']
}

/** "Ran 2 commands, read 1 file": the tools counted per category, in first-seen order. */
export function summarizeTools(tools: readonly Pick<ToolCall, 'name'>[]): string {
  const counts = new Map<Category, number>()
  for (const { name } of tools) {
    const category = TOOL_CATEGORIES[name] ?? 'other'
    counts.set(category, (counts.get(category) ?? 0) + 1)
  }
  const summary = [...counts]
    .map(([category, count]) => {
      const [verb, one, many] = CATEGORY_PHRASES[category]
      return `${verb} ${count} ${count === 1 ? one : many}`
    })
    .join(', ')
  return summary.charAt(0).toUpperCase() + summary.slice(1)
}

const inputOf = (tool: ToolLike): Record<string, unknown> =>
  typeof tool.input === 'object' && tool.input !== null ? (tool.input as Record<string, unknown>) : {}

/** `mcp__app__<plugin id>__<name>`: one of the app's actions (see `app-tools.ts`). */
const APP_ACTION = /^mcp__app__([a-z0-9-]+)__(.+)$/

/** A tool's name as a row shows it: an app action as `<plugin id>: <name>`, any other tool as is. */
export function toolTitle(name: string): string {
  const action = APP_ACTION.exec(name)
  return action ? `${action[1]}: ${action[2]}` : name
}

/**
 * The most useful input of a tool call (its command, file, pattern…), or else its name. An app
 * action's input holds its own fields: its first text value, or nothing.
 */
export function toolLabel(tool: ToolLike): string {
  const input = inputOf(tool)
  if (APP_ACTION.test(tool.name)) {
    return (Object.values(input).find((value) => typeof value === 'string' && value !== '') as string | undefined) ?? ''
  }
  const label =
    input.command ??
    input.file_path ??
    input.notebook_path ??
    input.pattern ??
    input.url ??
    input.query ??
    input.description
  return typeof label === 'string' && label ? label : tool.name
}

/** What an expanded tool call shows of its input: a command as is, anything else as JSON. */
export function toolDetail(tool: ToolLike): string {
  const { command } = inputOf(tool)
  return tool.name === 'Bash' && typeof command === 'string'
    ? command
    : JSON.stringify(tool.input ?? {}, null, 2)
}

const STATUS_ICONS: Record<ToolStatus, string> = {
  running: 'i-lucide-loader-circle',
  done: 'i-lucide-check',
  error: 'i-lucide-x',
  denied: 'i-lucide-ban',
  stopped: 'i-lucide-square'
}

/** The icon of a tool call in `status`. */
export const toolStatusIcon = (status: ToolStatus): string => STATUS_ICONS[status]

// The check of each `show-ui` input, by the input: the timeline is rebuilt on every event, and a
// surface keeps its identity between builds.
const checked = new WeakMap<object, ReturnType<typeof surfaceOf>>()
function checkedSurface(input: unknown): ReturnType<typeof surfaceOf> {
  if (typeof input !== 'object' || input === null) return surfaceOf(input)
  let result = checked.get(input)
  if (!result) checked.set(input, (result = surfaceOf(input)))
  return result
}

/**
 * The row `item` draws when it is a `show-ui` call with a surface the catalog takes, or a
 * `show-card` call with a card, running or done: a call that failed or was stopped showed the
 * model nothing, so it shows the user nothing either.
 */
function visualOf(item: TurnItem): TimelineRow | undefined {
  if (item.kind !== 'tool' || (item.status !== 'running' && item.status !== 'done')) return undefined
  if (item.name === SHOW_UI_TOOL) {
    const result = checkedSurface(item.input)
    return 'surface' in result ? { type: 'surface', id: item.id, surface: result.surface } : undefined
  }
  const card = item.name === SHOW_CARD_TOOL ? cardOf(item.input) : undefined
  return card ? { type: 'card', id: item.id, card } : undefined
}

// Consecutive tool calls become one group row; a surface or card, and everything else, is a row of its own.
function toRows(items: readonly TurnItem[]): TimelineRow[] {
  const rows: TimelineRow[] = []
  for (const item of items) {
    const last = rows.at(-1)
    const visual = visualOf(item)
    if (visual) rows.push(visual)
    else if (item.kind === 'tool' && last?.type === 'tools') last.tools.push(item)
    else if (item.kind === 'tool') rows.push({ type: 'tools', id: item.id, tools: [item], summary: '' })
    else rows.push({ type: item.kind, id: item.id, item })
  }
  for (const row of rows) if (row.type === 'tools') row.summary = summarizeTools(row.tools)
  return rows
}

/**
 * The timeline of `turn`. Like t3code: once a turn ends, everything before its last text folds
 * away. A turn whose start or end time is unknown (one reopened from history) never folds.
 */
export function buildTimeline(turn: Turn): Timeline {
  const finalIndex = turn.items.map((item) => item.kind).lastIndexOf('text')
  const { startedAt, endedAt } = turn
  if (
    turn.status === 'running' ||
    finalIndex === -1 ||
    startedAt === undefined ||
    endedAt === undefined
  ) {
    return { fold: null, cards: [], final: null, rows: toRows(turn.items) }
  }
  const duration = formatDuration(endedAt - startedAt)
  const before = turn.items.slice(0, finalIndex)
  const work = before.filter((item) => !visualOf(item))
  return {
    fold:
      work.length > 0
        ? {
            label: turn.status === 'stopped' ? `Stopped after ${duration}` : `Worked for ${duration}`,
            rows: toRows(work)
          }
        : null,
    cards: toRows(before.filter((item) => visualOf(item))),
    final: turn.items[finalIndex] as StreamedTurnItem,
    rows: toRows(turn.items.slice(finalIndex + 1))
  }
}
