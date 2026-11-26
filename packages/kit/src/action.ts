// Actions: what a plugin lets the assistant do, added from its main module (ADR 0009). Nuxt-free
// and Electron-free, like the rest of `@nuxtbuilder/kit/main`. The kit depends on no schema
// library: an action's input is any object with `shape` and `safeParse`, such as Zod's
// `z.object(...)`.

import { errorMessage } from './shared'

/** What `safeParse` answers: the parsed value, or why the value was refused. */
export type DesktopActionParse<T> = { success: true; data: T } | { success: false; error: unknown }

/**
 * An action's input schema: an object schema with its fields in `shape` and a `safeParse`, such
 * as a Zod `z.object({ ... })`. The plugin that runs actions for an agent reads `shape` (the
 * Claude Agent SDK takes a Zod shape for a tool), and the host checks every input with
 * `safeParse` before `run`.
 */
export interface DesktopActionInput<T = unknown> {
  readonly shape: object
  safeParse(value: unknown): DesktopActionParse<T>
}

/** One thing a plugin lets the assistant do, added with `ctx.addAction`. */
// `run` is a method, so an action of any input type is a `DesktopAction` (methods are bivariant).
export interface DesktopAction<T = unknown> {
  /** Unique within the plugin; follows the channel name rule, such as `tickets` or `open-ticket`. */
  name: string
  /** A short label for the user, such as `List my tickets`; the approval card shows it. */
  title?: string
  /** What the action does and returns, written for the model: when to use it, what each field means. */
  description: string
  /** The input's schema; `run` gets the parsed value. */
  input: DesktopActionInput<T>
  /**
   * `true` when the action changes nothing (it only reads), so the assistant may run it without
   * asking. Left out, the action changes something, and the user approves each run.
   */
  readOnly?: boolean
  /**
   * Does the work, in the main process, with the input already checked. What it returns, or
   * resolves with, must survive `JSON.stringify`; it goes to the model as the action's result. A
   * throw tells the model the action failed, with the error's message. `context.signal` aborts when
   * the caller stops waiting, such as the user stopping the assistant's reply: pass it to `fetch`
   * and the like, so the work stops too.
   */
  run(input: T, context: DesktopActionRun): unknown
}

/** What `run` gets besides its input. */
export interface DesktopActionRun {
  /** Aborts when the caller stops waiting for the result. */
  signal: AbortSignal
}

/**
 * Identity helper that types an action, with `run`'s input inferred from the schema:
 *
 * ```ts
 * ctx.addAction(defineAction({
 *   name: 'tickets',
 *   description: 'The Jira tickets assigned to the user that are not done.',
 *   input: z.object({}),
 *   readOnly: true,
 *   run: () => listTickets()
 * }))
 * ```
 */
export function defineAction<T>(action: DesktopAction<T>): DesktopAction<T> {
  return action
}

/**
 * The longest action id, in characters: a tool name has at most 64, and an MCP server's tools
 * take a prefix such as `mcp__app__` (10).
 */
export const MAX_ACTION_ID_LENGTH = 54

const ACTION_NAME_PATTERN = /^[a-z][a-zA-Z0-9-]*$/

/** The id of plugin `pluginId`'s action `name`: `<plugin id>__<name>`, a valid tool name. */
export const actionId = (pluginId: string, name: string): string => `${pluginId}__${name}`

/**
 * Throws unless `value` is an action plugin `pluginId` may add: a valid `name` whose id fits
 * `MAX_ACTION_ID_LENGTH`, a non-empty `description`, a string `title` if any, an `input` schema
 * object, a boolean `readOnly` if any, and a `run` function. The host and
 * `fakeDesktopMainContext` both check with it.
 */
export function checkDesktopAction(pluginId: string, value: unknown): asserts value is DesktopAction {
  const fail = (problem: string): never => {
    throw new TypeError(`Plugin "${pluginId}": ${problem}`)
  }
  if (typeof value !== 'object' || value === null) fail('an action must be an object.')
  const { name, title, description, input, readOnly, run } = value as Record<string, unknown>
  if (typeof name !== 'string' || !ACTION_NAME_PATTERN.test(name)) {
    fail(`invalid action name ${JSON.stringify(name)} (expected ${ACTION_NAME_PATTERN}).`)
  }
  const id = actionId(pluginId, name as string)
  if (id.length > MAX_ACTION_ID_LENGTH) {
    fail(`the action id "${id}" is longer than ${MAX_ACTION_ID_LENGTH} characters.`)
  }
  if (typeof description !== 'string' || description.trim() === '') {
    fail(`the action "${String(name)}" description must be a non-empty string.`)
  }
  if (title !== undefined && typeof title !== 'string') fail(`the action "${String(name)}" title must be a string.`)
  const schema = input as Partial<DesktopActionInput> | null | undefined
  if (
    typeof schema !== 'object' ||
    schema === null ||
    typeof schema.shape !== 'object' ||
    schema.shape === null ||
    typeof schema.safeParse !== 'function'
  ) {
    fail(`the action "${String(name)}" input must be a schema object with shape and safeParse, such as z.object(...).`)
  }
  if (readOnly !== undefined && typeof readOnly !== 'boolean') {
    fail(`the action "${String(name)}" readOnly must be a boolean.`)
  }
  if (typeof run !== 'function') fail(`the action "${String(name)}" run must be a function.`)
}

/**
 * Why `result` refused the input, one `field: message` per issue (a Zod error's `issues`), or
 * `undefined` when it parsed.
 */
export function inputProblem(result: DesktopActionParse<unknown>): string | undefined {
  if (result.success) return undefined
  const issues = (result.error as { issues?: unknown } | null)?.issues
  if (!Array.isArray(issues) || issues.length === 0) return errorMessage(result.error)
  return issues
    .map((issue: { path?: unknown; message?: unknown }) => {
      const path = Array.isArray(issue.path) && issue.path.length > 0 ? issue.path.join('.') : 'input'
      return `${path}: ${String(issue.message)}`
    })
    .join('; ')
}

/**
 * Runs `action` with `input` once its schema accepts it; rejects with the fields it refused,
 * naming the action as `label`. What the host's `runAction` and the fake context do.
 */
export async function runDesktopAction(
  action: DesktopAction,
  input: unknown,
  label: string,
  signal: AbortSignal = new AbortController().signal
): Promise<unknown> {
  if (signal.aborted) throw new Error(`The action "${label}" was stopped before it ran.`)
  const parsed = action.input.safeParse(input)
  const problem = inputProblem(parsed)
  if (problem !== undefined) throw new Error(`Invalid input for the action "${label}": ${problem}`)
  return await action.run((parsed as { data: unknown }).data, { signal })
}

/** An action as the assistant panel's plugin sees it (`DesktopAssistant.actions`). */
export interface DesktopActionInfo {
  /** `<plugin id>__<name>` (`actionId`); what `runAction` takes. */
  id: string
  pluginId: string
  name: string
  title?: string
  description: string
  /** Whether the action changes nothing; `false` when the plugin left `readOnly` out. */
  readOnly: boolean
  input: DesktopActionInput
}

/** A page of the app's navigation (its nav items), for the assistant. */
export interface DesktopAppPage {
  label: string
  /** The page's absolute path, such as `/jira`. */
  path: string
}

/** A command the page in the main window offers (core's `useCommands`), as the assistant sees it. */
export interface DesktopCommandInfo {
  id: string
  label: string
}

/** What `DesktopAssistant.open` shows: a page of the app, or Settings at a section. */
export type DesktopOpenLink = { kind: 'page'; path: string } | { kind: 'settings'; section?: string }

/**
 * What the host gives the plugin that fills the assistant panel, and no other (ADR 0009): every
 * plugin's actions, the app's pages, and a way to show one. The host asks the user nothing: before
 * running an action that is not `readOnly`, that plugin must ask the user.
 */
export interface DesktopAssistant {
  /** Every action the plugins added, in plugin order; read again on each call. */
  actions(): readonly DesktopActionInfo[]
  /**
   * Runs the action `id` with `input`, checked against its schema; resolves with what it returns.
   * Rejects for an unknown id, for input the schema refuses, and when the action throws.
   * `options.signal` reaches the action's `run`, to stop its work; an aborted one runs nothing.
   */
  runAction(id: string, input: unknown, options?: { signal?: AbortSignal }): Promise<unknown>
  /**
   * The commands the page in the main window offers now (ADR 0010), the ⌘K palette's; they change
   * as the user moves between pages. Empty when no main window is open.
   */
  commands(): readonly DesktopCommandInfo[]
  /**
   * Asks the page to run the command `id`, as the user would from ⌘K; resolves once it ran. Rejects
   * for a command the page does not offer, when it fails or does not answer, and when
   * `options.signal` aborts.
   */
  runCommand(id: string, options?: { signal?: AbortSignal }): Promise<void>
  /** The app's nav items, in order. */
  pages: readonly DesktopAppPage[]
  /** The ids of the Settings sections, built-in ones first. */
  settingsSections: readonly string[]
  /**
   * Shows `link` in the main window as a deep link would: a static page of the shell, or Settings at
   * a section (its first one for an unknown id). Returns `false`, showing nothing, for a path that is
   * not plain segments (`/jira`, `/planner/week`) or when no main window is open.
   */
  open(link: DesktopOpenLink): boolean
}
