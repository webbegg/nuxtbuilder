// A2UI v1.0 surfaces Claude builds in the chat (kit ADR 0012): our catalog of Nuxt UI components,
// the host's check of a `show-ui` batch, the data model's JSON Pointers, `@path` and `@call`
// values, and the `action` a button sends back. A stated subset of A2UI: one surface per call,
// made by a `createSurface` and updated within the call. Pure: no Vue, Nuxt or Electron imports.
import { z } from 'zod'
import { cardLinkOf } from './card'

/** Our catalog's id: the `catalogId` of every surface Claude creates. */
export const A2UI_CATALOG_ID = 'https://nuxtbuilder.dev/a2ui/catalogs/nuxt-ui/v1'

/** The `show-ui` action's tool (`mcp__app__<plugin id>__<name>`, see `app-tools.ts`). */
export const SHOW_UI_TOOL = 'mcp__app__ai-chat__show-ui'

export type DataModel = Record<string, unknown>

/** A component of a surface: its `id`, its catalog name and its props. */
export interface A2uiComponent {
  id: string
  component: string
  [prop: string]: unknown
}

/** A surface as drawn: its components by id, from `root`, and its data model. */
export interface Surface {
  surfaceId: string
  catalogId: string
  components: Record<string, A2uiComponent>
  dataModel: DataModel
}

/** A2UI's standard validation error: `path` is a JSON Pointer into the `show-ui` input. */
export interface A2uiError {
  code: 'VALIDATION_FAILED'
  surfaceId: string
  path: string
  message: string
}

/** The renderer-to-agent `action` message a button sends. */
export interface A2uiAction {
  version: '1.0'
  action: {
    name: string
    surfaceId: string
    sourceComponentId: string
    timestamp: string
    userMessage?: string
    context: Record<string, unknown>
  }
}

/** A `@checks` entry: the message shows while the condition is false. */
export interface A2uiCheck {
  condition: unknown
  message: string
}

/** A button's component: its action sends an event. */
export type ButtonComponent = A2uiComponent & {
  label: unknown
  action: { event: { name: string; userMessage?: string; context?: Record<string, unknown> } }
}

const LIMITS = {
  messages: 20,
  components: 100,
  depth: 10,
  rows: 100,
  drawn: 1000,
  // What drawing the surface costs, over every drawn component (template rows included).
  text: 100_000,
  cells: 5000,
  calls: 5000,
  dataModel: 20_000,
  errors: 20
}

// UAX #31 identifiers, ASCII only: `send_button`, not `send-button` or `1st`.
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const identifier = z
  .string()
  .regex(IDENTIFIER, 'Use an identifier: letters, digits and "_", not starting with a digit, such as "send_button".')

const pathRef = z.strictObject({ '@path': z.string().max(256) })
const callRef = z.strictObject({ '@call': z.string().max(64), args: z.record(z.string(), z.unknown()).optional() })
const dynamic = (literal: z.ZodType) => z.union([literal, pathRef, callRef])
const dynString = (max: number) => dynamic(z.string().max(max))
const childList = z.union([
  z.array(identifier).max(50),
  z.strictObject({ componentId: identifier, path: z.string().max(256) })
])
const options = (max: number) =>
  z.array(z.strictObject({ label: z.string().min(1).max(120), value: z.string().max(200) })).min(1).max(max)
const color = z.enum(['info', 'success', 'warning', 'error'])
const field = { label: dynString(120), value: pathRef }
const panels = z.array(z.strictObject({ title: dynString(60), child: identifier })).min(1).max(10)
const layout = {
  children: childList,
  gap: z.enum(['sm', 'md', 'lg']).optional(),
  align: z.enum(['start', 'center', 'end']).optional()
}

interface CatalogEntry {
  props: z.ZodRawShape
  /** How the model reads it, in the tool's description. */
  signature: string
}

/** Our catalog: 21 Nuxt UI components. */
const CATALOG: Record<string, CatalogEntry> = {
  Text: {
    props: { text: dynString(4000), variant: z.enum(['body', 'caption']).optional() },
    signature: 'Text(text: markdown, variant?: "body"|"caption")'
  },
  Card: {
    props: { title: dynString(120).optional(), description: dynString(300).optional(), children: childList },
    signature: 'Card(title?, description?, children)'
  },
  Row: { props: layout, signature: 'Row(children, gap?: "sm"|"md"|"lg", align?: "start"|"center"|"end")' },
  Column: { props: layout, signature: 'Column(children, gap?, align?)' },
  Tabs: { props: { items: panels }, signature: 'Tabs(items: [{title, child: id}])' },
  Accordion: { props: { items: panels }, signature: 'Accordion(items: [{title, child: id}])' },
  Separator: { props: {}, signature: 'Separator()' },
  Alert: {
    props: { title: dynString(200), description: dynString(1000).optional(), color: color.optional() },
    signature: 'Alert(title, description?, color?: "info"|"success"|"warning"|"error")'
  },
  Badge: {
    props: { label: dynString(60), color: z.enum(['neutral', 'primary', 'info', 'success', 'warning', 'error']).optional() },
    signature: 'Badge(label, color?: "neutral"|"primary"|"info"|"success"|"warning"|"error")'
  },
  Avatar: { props: { name: dynString(60) }, signature: 'Avatar(name) - initials, no image' },
  Table: {
    props: {
      columns: z
        .array(z.strictObject({ key: z.string().min(1).max(40), label: z.string().min(1).max(60) }))
        .min(1)
        .max(8),
      rows: dynamic(z.array(z.record(z.string(), z.unknown())).max(LIMITS.rows))
    },
    signature: 'Table(columns: [{key, label}], rows: [{<key>: value}] or {"@path"})'
  },
  Progress: {
    props: { value: dynamic(z.number()), max: z.number().positive().optional(), label: dynString(120).optional() },
    signature: 'Progress(value: number, max? = 100, label?)'
  },
  Timeline: {
    props: {
      items: z
        .array(
          z.strictObject({
            title: dynString(120),
            description: dynString(300).optional(),
            date: dynString(40).optional()
          })
        )
        .min(1)
        .max(20)
    },
    signature: 'Timeline(items: [{title, description?, date?}])'
  },
  Input: {
    props: { ...field, placeholder: z.string().max(120).optional(), type: z.enum(['text', 'email', 'number']).optional() },
    signature: 'Input(label, value: {"@path"}, placeholder?, type?: "text"|"email"|"number")'
  },
  Textarea: {
    props: { ...field, placeholder: z.string().max(120).optional() },
    signature: 'Textarea(label, value: {"@path"}, placeholder?)'
  },
  Select: {
    props: { ...field, items: options(50), placeholder: z.string().max(120).optional() },
    signature: 'Select(label, value: {"@path"}, items: [{label, value}], placeholder?)'
  },
  Checkbox: { props: field, signature: 'Checkbox(label, value: {"@path"} to a boolean)' },
  Switch: { props: field, signature: 'Switch(label, value: {"@path"} to a boolean)' },
  RadioGroup: {
    props: { ...field, items: options(20) },
    signature: 'RadioGroup(label, value: {"@path"}, items: [{label, value}])'
  },
  Button: {
    props: {
      label: dynString(60),
      variant: z.enum(['primary', 'default']).optional(),
      action: z.strictObject({
        event: z.strictObject({
          name: identifier,
          userMessage: z.string().min(1).max(200).optional(),
          context: z
            .record(identifier, z.unknown())
            .refine((context) => Object.keys(context).length <= 20, 'At most 20 context values.')
            .optional()
        })
      })
    },
    signature:
      'Button(label, action: {event: {name, userMessage?, context?: {<key>: value or {"@path"}}}}, variant?: "primary"|"default")'
  },
  Link: {
    props: {
      label: z.string().min(1).max(60),
      to: z
        .string()
        .max(2000)
        .refine((to) => cardLinkOf(to) !== undefined, 'Use an app page path such as "/tasks", or an https:// URL.')
    },
    signature: 'Link(label, to: app path such as "/tasks", or an https URL)'
  }
}

/** The catalog's component names. */
export const A2UI_COMPONENTS = Object.keys(CATALOG) as [string, ...string[]]

/** The catalog as the model reads it: one signature per line. */
export const catalogSignatures = (): string => A2UI_COMPONENTS.map((name) => CATALOG[name]!.signature).join('\n')

// The functions `@call` may use (A2UI's basic catalog names and arguments), all checks. No
// `regex`: a pattern the model writes can backtrack for minutes, and no heuristic rules that out.
const FUNCTIONS: Record<string, { required: string[]; optional: string[] }> = {
  required: { required: ['value'], optional: [] },
  email: { required: ['value'], optional: [] },
  length: { required: ['value'], optional: ['min', 'max'] },
  and: { required: ['values'], optional: [] },
  or: { required: ['values'], optional: [] },
  not: { required: ['value'], optional: [] }
}

/**
 * A copy of JSON `value`. Not `structuredClone`: the page holds a tool's input in a Vue proxy,
 * which it cannot copy.
 */
export const copyJson = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const escapeToken = (token: string | number | symbol): string =>
  String(token).replace(/~/g, '~0').replace(/\//g, '~1')

// How deep a prop's value may nest.
const MAX_NESTING = 32

/**
 * The directive errors in `value`, a component's props: every key with one leading `@` must be a
 * `{"@path"}` or a `{"@call", "args"}` of a declared function.
 */
function directiveErrors(
  value: unknown,
  path: string,
  fail: (path: string, message: string) => void,
  nesting = 0
): void {
  if (nesting > MAX_NESTING) return fail(path, `A value nests at most ${MAX_NESTING} levels.`)
  if (Array.isArray(value)) {
    value.forEach((item, index) => directiveErrors(item, `${path}/${index}`, fail, nesting + 1))
    return
  }
  if (!isRecord(value)) return
  const keys = Object.keys(value)
  const directives = keys.filter((key) => key.startsWith('@') && !key.startsWith('@@'))
  if (directives.length === 0) {
    for (const key of keys) directiveErrors(value[key], `${path}/${escapeToken(key)}`, fail, nesting + 1)
    return
  }
  if (keys.length === 1 && directives[0] === '@path' && typeof value['@path'] === 'string') return
  if (directives.length === 1 && directives[0] === '@call' && keys.every((key) => key === '@call' || key === 'args')) {
    const name = value['@call']
    const declared = typeof name === 'string' && Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name] : undefined
    if (!declared) {
      fail(path, `Unknown function ${JSON.stringify(name)}: this catalog has ${Object.keys(FUNCTIONS).join(', ')}.`)
      return
    }
    const args = isRecord(value.args) ? value.args : {}
    for (const key of Object.keys(args)) {
      if (!declared.required.includes(key) && !declared.optional.includes(key)) {
        fail(`${path}/args/${escapeToken(key)}`, `"${String(name)}" takes no "${key}".`)
      }
    }
    for (const key of declared.required) if (!(key in args)) fail(`${path}/args`, `"${String(name)}" needs "${key}".`)
    for (const key of Object.keys(args)) directiveErrors(args[key], `${path}/args/${escapeToken(key)}`, fail, nesting + 1)
    return
  }
  fail(path, `Unknown directive ${directives.map((key) => JSON.stringify(key)).join(', ')}: use {"@path": "/a/b"} or {"@call": "required", "args": {…}}.`)
}

/** The ids a component's props refer to, by the prop that holds them; a template's with its path. */
function childIds(component: A2uiComponent): Array<{ prop: string; ids: string[]; template?: string }> {
  const refs: Array<{ prop: string; ids: string[]; template?: string }> = []
  const { children, items } = component
  if (Array.isArray(children)) refs.push({ prop: 'children', ids: children as string[] })
  else if (isRecord(children) && typeof children.componentId === 'string') {
    refs.push({ prop: 'children', ids: [children.componentId], template: String(children.path) })
  }
  if ((component.component === 'Tabs' || component.component === 'Accordion') && Array.isArray(items)) {
    refs.push({ prop: 'items', ids: items.map((item) => (item as { child: string }).child) })
  }
  return refs
}

/**
 * What drawing the checked tree costs, as the page would draw it with its data model: the
 * characters of text, the table cells and the `@call`s of checks over every drawn component,
 * template rows included. Small inputs can otherwise draw a lot (a table of 100 rows in each of
 * 100 template rows).
 */
function drawCostErrors(
  components: ReadonlyMap<string, { component: A2uiComponent; origin: string }>,
  model: DataModel,
  fail: (path: string, message: string) => void
): void {
  const cost = { text: 0, cells: 0, calls: 0 }
  const callsOf = new Map<string, number>()
  const draw = (id: string, scope: string): void => {
    if (cost.text > LIMITS.text || cost.cells > LIMITS.cells || cost.calls > LIMITS.calls) return
    const { component } = components.get(id)!
    const checks = component['@checks']
    const props = Object.fromEntries(
      Object.entries(component).filter(([key]) => key !== 'children' && key !== 'action' && key !== '@checks')
    )
    const shown = resolveValue(props, model, scope)
    cost.text += JSON.stringify(shown).length
    if (component.component === 'Table' && isRecord(shown) && Array.isArray(shown.rows)) {
      cost.cells += Math.min(shown.rows.length, LIMITS.rows) * (Array.isArray(component.columns) ? component.columns.length : 0)
    }
    if (!callsOf.has(id)) callsOf.set(id, (JSON.stringify(checks ?? []).match(/"@call"/g) ?? []).length)
    cost.calls += callsOf.get(id)!
    for (const { ids, template } of childIds(component)) {
      if (template === undefined) for (const child of ids) draw(child, scope)
      else for (const row of childScopes({ componentId: ids[0], path: template }, model, scope)) draw(row.id, row.scope)
    }
  }
  draw('root', '')
  if (cost.text > LIMITS.text) fail('/messages', `A surface draws at most ${LIMITS.text} characters of text, counting each template row.`)
  if (cost.cells > LIMITS.cells) fail('/messages', `A surface draws at most ${LIMITS.cells} table cells, counting each template row.`)
  if (cost.calls > LIMITS.calls) fail('/messages', `A surface's checks make at most ${LIMITS.calls} calls, counting each template row.`)
}

const MESSAGE_KINDS = 'createSurface, updateComponents or updateDataModel'
const CREATE_KEYS = ['surfaceId', 'catalogId', 'components', 'dataModel', 'sendDataModel', 'metadata']

// The most JSON a `show-ui` input may hold, checked before anything else.
const MAX_INPUT = 200_000

/**
 * The surface a `show-ui` input (`{ messages }`) creates, checked whole against A2UI v1.0 and our
 * catalog; or its errors, in A2UI's format, so the model can fix the call. Never throws.
 */
export function surfaceOf(input: unknown): { surface: Surface } | { errors: A2uiError[] } {
  const tooBig = (message: string): { errors: A2uiError[] } => ({
    errors: [{ code: 'VALIDATION_FAILED', surfaceId: '', path: '/messages', message }]
  })
  try {
    if ((JSON.stringify(input) ?? '').length > MAX_INPUT) {
      return tooBig(`A show-ui call holds at most ${MAX_INPUT} characters of JSON.`)
    }
    return checkBatch(input)
  } catch {
    return tooBig('The surface nests too deep or is too large to check.')
  }
}

function checkBatch(input: unknown): { surface: Surface } | { errors: A2uiError[] } {
  const errors: A2uiError[] = []
  let surfaceId = ''
  const fail = (path: string, message: string): void => {
    if (errors.length < LIMITS.errors) errors.push({ code: 'VALIDATION_FAILED', surfaceId, path, message })
  }
  const batch = z.object({ messages: z.array(z.unknown()).min(1).max(LIMITS.messages) }).safeParse(input)
  if (!batch.success) {
    fail('/messages', `Send "messages": 1 to ${LIMITS.messages} A2UI v1.0 messages, a createSurface first.`)
    return { errors }
  }
  const components = new Map<string, { component: A2uiComponent; origin: string }>()
  let dataModel: DataModel = {}
  let dataModelAt = ''
  let created = false
  let tooMany = false

  const addComponents = (list: unknown, at: string): void => {
    if (!Array.isArray(list)) return fail(at, 'Components are an array.')
    const seen = new Set<string>()
    list.forEach((item, index) => {
      const itemAt = `${at}/${index}`
      if (!isRecord(item)) return fail(itemAt, 'A component is an object with "id" and "component".')
      if (typeof item.id !== 'string' || !IDENTIFIER.test(item.id)) {
        return fail(`${itemAt}/id`, 'Use an identifier: letters, digits and "_", not starting with a digit, such as "send_button".')
      }
      if (seen.has(item.id)) return fail(`${itemAt}/id`, `"${item.id}" is twice in this message.`)
      seen.add(item.id)
      if (components.size >= LIMITS.components && !components.has(item.id)) {
        tooMany = true
        return
      }
      if (typeof item.component !== 'string') return fail(`${itemAt}/component`, 'Name the component from the catalog.')
      components.set(item.id, { component: copyJson(item) as A2uiComponent, origin: itemAt })
    })
  }

  batch.data.messages.forEach((message, index) => {
    const at = `/messages/${index}`
    if (!isRecord(message)) return fail(at, 'A message is an object.')
    if (message.version !== '1.0') return fail(`${at}/version`, 'Use "version": "1.0".')
    const kinds = Object.keys(message).filter((key) => key !== 'version')
    if (kinds.length !== 1) return fail(at, `A message has "version" and exactly one of ${MESSAGE_KINDS}.`)
    const kind = kinds[0]!
    const body = message[kind]
    const bodyAt = `${at}/${kind}`
    if (kind === 'createSurface') {
      if (created) {
        return fail(at, 'One call shows one surface: one createSurface, then updates to it. Show another surface with another call.')
      }
      created = true
      if (!isRecord(body)) return fail(bodyAt, 'createSurface is an object.')
      if (typeof body.surfaceId !== 'string' || !IDENTIFIER.test(body.surfaceId)) {
        return fail(`${bodyAt}/surfaceId`, 'Use an identifier: letters, digits and "_", such as "leave_request".')
      }
      surfaceId = body.surfaceId
      if (body.catalogId !== A2UI_CATALOG_ID) fail(`${bodyAt}/catalogId`, `Use "catalogId": "${A2UI_CATALOG_ID}".`)
      if (body.sendDataModel === true) {
        fail(`${bodyAt}/sendDataModel`, 'Not supported: a button sends what it needs in its action context.')
      }
      for (const key of Object.keys(body)) if (!CREATE_KEYS.includes(key)) fail(`${bodyAt}/${escapeToken(key)}`, `Unknown key "${key}".`)
      if (body.dataModel !== undefined) {
        if (!isRecord(body.dataModel)) fail(`${bodyAt}/dataModel`, 'The data model is an object.')
        else dataModel = copyJson(body.dataModel) as DataModel
        dataModelAt = `${bodyAt}/dataModel`
      }
      if (body.components !== undefined) addComponents(body.components, `${bodyAt}/components`)
      return
    }
    if (!created) return fail(at, 'Start with a createSurface.')
    if (kind === 'deleteSurface') return fail(at, 'Not supported: a surface stays. Show a new one with another call.')
    if (kind !== 'updateComponents' && kind !== 'updateDataModel') {
      return fail(`${at}/${escapeToken(kind)}`, `Unknown message "${kind}": use ${MESSAGE_KINDS}.`)
    }
    if (!isRecord(body)) return fail(bodyAt, `${kind} is an object.`)
    if (body.surfaceId !== surfaceId) return fail(`${bodyAt}/surfaceId`, `Update the surface this call created, "${surfaceId}".`)
    if (kind === 'updateComponents') return addComponents(body.components, `${bodyAt}/components`)
    const path = body.path ?? '/'
    if (typeof path !== 'string' || !(path === '' || path.startsWith('/'))) {
      return fail(`${bodyAt}/path`, 'A path is a JSON Pointer, such as "/form/name".')
    }
    if (!('value' in body)) return fail(bodyAt, 'updateDataModel needs "value" (null deletes).')
    dataModelAt = `${bodyAt}/value`
    if (path === '' || path === '/') {
      if (body.value === null) dataModel = {}
      else if (isRecord(body.value)) dataModel = copyJson(body.value) as DataModel
      else fail(`${bodyAt}/value`, 'The data model is an object.')
    } else if (!writePointer(dataModel, path, copyJson(body.value))) {
      fail(`${bodyAt}/path`, 'This path cannot be written: an array grows one item at a time, at its end, and takes only indexes.')
    }
  })
  if (!created) return { errors }

  if (tooMany) fail('/messages', `A surface has at most ${LIMITS.components} components.`)
  if (JSON.stringify(dataModel).length > LIMITS.dataModel) {
    fail(dataModelAt, `The data model is at most ${LIMITS.dataModel} characters of JSON.`)
  }
  if (!components.has('root')) fail('/messages', 'One component must have "id": "root"; the surface draws from it.')

  const shaped = new Set<string>()
  const parents = new Map<string, string>()
  for (const [id, { component, origin }] of components) {
    const name = component.component
    const entry = Object.hasOwn(CATALOG, name) ? CATALOG[name] : undefined
    if (!entry) {
      fail(`${origin}/component`, `Unknown component "${name}": this catalog has ${A2UI_COMPONENTS.join(', ')}.`)
      continue
    }
    const { '@checks': checks, '@accessibility': accessibility, '@catalogId': catalog, '@metadata': metadata, ...rest } =
      component
    const props = Object.fromEntries(Object.entries(rest).filter(([key]) => key !== 'id' && key !== 'component'))
    if (catalog !== undefined && catalog !== A2UI_CATALOG_ID) fail(`${origin}/@catalogId`, `Use "${A2UI_CATALOG_ID}".`)
    if (metadata !== undefined && (!isRecord(metadata) || JSON.stringify(metadata).length > 2000)) {
      fail(`${origin}/@metadata`, 'Metadata is an object of at most 2000 characters of JSON.')
    }
    // Directives first: their errors say more than the schema's.
    for (const key of Object.keys(props)) directiveErrors(props[key], `${origin}/${escapeToken(key)}`, fail)
    const parsed = z.strictObject(entry.props).safeParse(props)
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const at = `${origin}${issue.path.map((token) => `/${escapeToken(token)}`).join('')}`
        if (issue.code === 'unrecognized_keys') {
          for (const key of issue.keys) fail(`${at}/${escapeToken(key)}`, `${name} has no "${key}".`)
        } else {
          fail(at, issue.message)
        }
      }
    }
    if (checks !== undefined) {
      const checked = z
        .array(z.strictObject({ condition: z.unknown(), message: z.string().min(1).max(200) }))
        .max(10)
        .safeParse(checks)
      if (!checked.success) fail(`${origin}/@checks`, 'Checks are up to 10 {condition, message}.')
      else checked.data.forEach((check, index) => directiveErrors(check.condition, `${origin}/@checks/${index}/condition`, fail))
    }
    if (accessibility !== undefined) {
      const ok = z
        .strictObject({ label: z.string().max(200).optional(), description: z.string().max(500).optional() })
        .safeParse(accessibility).success
      if (!ok) fail(`${origin}/@accessibility`, 'Accessibility is {label?, description?}.')
    }
    if (!parsed.success) continue
    shaped.add(id)
    // A tree: each component is listed once, under one parent. That keeps checking and drawing it
    // linear; shared children would multiply both.
    for (const { prop, ids } of childIds(component)) {
      const listed = new Set<string>()
      for (const child of ids) {
        if (!components.has(child)) fail(`${origin}/${prop}`, `No component has id "${child}".`)
        else if (listed.has(child)) fail(`${origin}/${prop}`, `"${child}" is listed twice; a component appears once.`)
        else if (parents.has(child)) {
          fail(`${origin}/${prop}`, `"${child}" already has a parent ("${parents.get(child)}"); a component appears once.`)
        } else parents.set(child, id)
        listed.add(child)
      }
    }
  }
  if (errors.length > 0) return { errors }

  // From `root`: no cycle, no deeper than the limit, no template inside a template, and no more
  // drawn components than the limit, counting each template's rows.
  let drawn = 0
  const walk = (id: string, depth: number, path: ReadonlySet<string>, rows: number, inTemplate: boolean): void => {
    const entry = components.get(id)
    if (!entry) return
    if (path.has(id)) return fail(entry.origin, `"${id}" leads back to itself: a cycle.`)
    if (depth > LIMITS.depth) return fail(entry.origin, `Nesting goes deeper than ${LIMITS.depth} levels.`)
    drawn += rows
    const inside = new Set(path).add(id)
    for (const { prop, ids, template } of childIds(entry.component)) {
      if (template !== undefined && inTemplate) {
        fail(`${entry.origin}/${prop}`, 'A template cannot hold another template.')
        continue
      }
      const items = template === undefined ? undefined : readPointer(dataModel, absolutePath(template))
      const count = template === undefined ? rows : Array.isArray(items) ? Math.min(items.length, LIMITS.rows) : 0
      for (const child of ids) walk(child, depth + 1, inside, count, inTemplate || template !== undefined)
    }
  }
  walk('root', 1, new Set(), 1, false)
  if (drawn > LIMITS.drawn) {
    fail('/messages', `A surface draws at most ${LIMITS.drawn} components, counting each template row; this one draws ${drawn}.`)
  }
  if (errors.length === 0) drawCostErrors(components, dataModel, fail)

  if (errors.length > 0) return { errors }
  return {
    surface: {
      surfaceId,
      catalogId: A2UI_CATALOG_ID,
      components: Object.fromEntries([...components].map(([id, { component }]) => [id, component])),
      dataModel
    }
  }
}

/** The tokens of a JSON Pointer; `/` is the root, as in A2UI. */
function tokensOf(pointer: string): string[] {
  if (pointer === '' || pointer === '/') return []
  return pointer
    .replace(/^\//, '')
    .split('/')
    .map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~'))
}

/** The value at `pointer` in `model`; `undefined` when there is none. */
export function readPointer(model: unknown, pointer: string): unknown {
  let value = model
  for (const token of tokensOf(pointer)) {
    if (Array.isArray(value) && /^\d+$/.test(token)) value = value[Number(token)]
    else if (isRecord(value) && Object.hasOwn(value, token)) value = value[token]
    else return undefined
  }
  return value
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const INDEX = /^(?:0|[1-9]\d{0,5})$/

/**
 * Writes `value` at `pointer` in `model`, creating what is missing; `null` deletes the key. An
 * array takes only indexes and grows one item at a time, at its end; not at all with `grow: false`,
 * as an input writes, so a template draws only the rows the host checked. `false`, and nothing
 * written, for any other path.
 */
export function writePointer(
  model: DataModel,
  pointer: string,
  value: unknown,
  { grow = true }: { grow?: boolean } = {}
): boolean {
  const tokens = tokensOf(pointer)
  if (tokens.length === 0 || tokens.some((token) => UNSAFE_KEYS.has(token))) return false
  // Check the whole path before writing anything.
  let probe: unknown = model
  for (const token of tokens) {
    if (Array.isArray(probe)) {
      if (!INDEX.test(token) || Number(token) > probe.length - (grow ? 0 : 1)) return false
      probe = probe[Number(token)]
    } else if (isRecord(probe)) {
      probe = Object.hasOwn(probe, token) ? probe[token] : undefined
    } else {
      // A container to create: an array when the token is an index, which must be its first.
      if (/^\d+$/.test(token) && (token !== '0' || !grow)) return false
      probe = undefined
    }
  }
  let parent: unknown = model
  for (const [index, token] of tokens.slice(0, -1).entries()) {
    const container = parent as Record<string, unknown>
    if (!isRecord(container[token]) && !Array.isArray(container[token])) {
      container[token] = /^\d+$/.test(tokens[index + 1]!) ? [] : {}
    }
    parent = container[token]
  }
  const last = tokens.at(-1)!
  if (Array.isArray(parent)) {
    if (value === null) parent.splice(Number(last), 1)
    else parent[Number(last)] = value
  } else if (isRecord(parent)) {
    if (value === null) delete parent[last]
    else parent[last] = value
  }
  return true
}

/** `path` made absolute: a relative path reads from the template item at `scope`. */
export const absolutePath = (path: string, scope = ''): string =>
  path.startsWith('/') ? path : `${scope === '/' ? '' : scope}/${path}`

/** How A2UI reads a value as a boolean. */
export const truthy = (value: unknown): boolean =>
  value === true ||
  (typeof value === 'number' && value !== 0 && !Number.isNaN(value)) ||
  (typeof value === 'string' && value !== '' && value !== 'false') ||
  (Array.isArray(value) && value.length > 0) ||
  isRecord(value)

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function callFunction(name: string, args: Record<string, unknown>): unknown {
  const { value } = args
  switch (name) {
    case 'required':
      return !(
        value === undefined ||
        value === null ||
        (typeof value === 'string' && value.trim() === '') ||
        (Array.isArray(value) && value.length === 0)
      )
    case 'email':
      // An address has at most 254 characters, which also keeps the pattern quick.
      return typeof value === 'string' && value.length <= 254 && EMAIL.test(value)
    case 'length': {
      const size = typeof value === 'string' || Array.isArray(value) ? value.length : undefined
      const { min, max } = args
      return (
        size !== undefined && (typeof min !== 'number' || size >= min) && (typeof max !== 'number' || size <= max)
      )
    }
    case 'and':
      return Array.isArray(args.values) && args.values.every(truthy)
    case 'or':
      return Array.isArray(args.values) && args.values.some(truthy)
    case 'not':
      return !truthy(value)
    default:
      return undefined
  }
}

/** `value` resolved against `model`: `@path` reads it (relative to `scope`), `@call` calls a function. */
export function resolveValue(value: unknown, model: unknown, scope = ''): unknown {
  if (Array.isArray(value)) return value.map((item) => resolveValue(item, model, scope))
  if (!isRecord(value)) return value
  if (typeof value['@path'] === 'string') return readPointer(model, absolutePath(value['@path'], scope))
  if (typeof value['@call'] === 'string') {
    const args = isRecord(value.args) ? value.args : {}
    const resolved = Object.fromEntries(Object.entries(args).map(([key, arg]) => [key, resolveValue(arg, model, scope)]))
    return callFunction(value['@call'], resolved)
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveValue(item, model, scope)]))
}

/** The messages of the `checks` that fail against `model`. */
export function failingChecks(checks: readonly A2uiCheck[] | undefined, model: unknown, scope = ''): string[] {
  return (checks ?? []).filter((check) => !truthy(resolveValue(check.condition, model, scope))).map((check) => check.message)
}

/** The children a `children` prop draws: by id in the same scope, or one per item of a template. */
export function childScopes(list: unknown, model: unknown, scope = ''): Array<{ id: string; scope: string }> {
  if (Array.isArray(list)) return list.map((id) => ({ id: String(id), scope }))
  if (!isRecord(list) || typeof list.componentId !== 'string' || typeof list.path !== 'string') return []
  const base = absolutePath(list.path, scope)
  const items = readPointer(model, base)
  if (!Array.isArray(items)) return []
  const prefix = base === '/' ? '' : base
  return items.slice(0, LIMITS.rows).map((_, index) => ({ id: list.componentId as string, scope: `${prefix}/${index}` }))
}

/** The `action` a press of `button` sends: its event, with its context read from `model`. */
export function actionOf(options: {
  surfaceId: string
  button: ButtonComponent
  model: unknown
  scope?: string
  at: number
}): A2uiAction {
  const { surfaceId, button, model, scope = '', at } = options
  const { name, userMessage, context = {} } = button.action.event
  return {
    version: '1.0',
    action: {
      name,
      surfaceId,
      sourceComponentId: button.id,
      timestamp: new Date(at).toISOString(),
      ...(userMessage !== undefined && { userMessage }),
      context: Object.fromEntries(
        Object.entries(context).map(([key, value]) => [key, resolveValue(value, model, scope) ?? null])
      )
    }
  }
}

const ACTION_BLOCK = /^([\s\S]*?)\n\n```a2ui-action\n([^\n]*)\n```$/
const ACTION = z.object({
  version: z.literal('1.0'),
  action: z.object({
    name: z.string(),
    surfaceId: z.string(),
    sourceComponentId: z.string(),
    timestamp: z.string(),
    userMessage: z.string().optional(),
    context: z.record(z.string(), z.unknown())
  })
})

/**
 * The user's message for `action`: the `label` of the button the user pressed, then the action.
 * Not its `userMessage`, which the user never saw: what the user clicks is what they say. The
 * model still reads `userMessage` in the action.
 */
export const actionPrompt = (action: A2uiAction, label: string): string =>
  `${label}\n\n\`\`\`a2ui-action\n${JSON.stringify(action)}\n\`\`\``

/** The values `action` sent, as the chat shows them under its message: name, then text. */
export const actionSummary = (action: A2uiAction): Array<[string, string]> =>
  Object.entries(action.action.context).map(([name, value]) => [
    name,
    typeof value === 'string' ? value : JSON.stringify(value)
  ])

/** The text and action of a message a button sent; `undefined` for any other message. */
export function actionOfPrompt(prompt: string): { text: string; action: A2uiAction } | undefined {
  const match = ACTION_BLOCK.exec(prompt)
  if (!match) return undefined
  try {
    const parsed = ACTION.safeParse(JSON.parse(match[2]!))
    return parsed.success ? { text: match[1]!, action: parsed.data as A2uiAction } : undefined
  } catch {
    return undefined
  }
}

/**
 * The `show-ui` action's input: a list of message objects, kept whole. The host checks them with
 * `surfaceOf`, so every mistake comes back as an A2UI error with its path, and the chat draws the
 * same messages the host checked.
 */
export const SHOW_UI_INPUT = {
  messages: z
    .array(z.looseObject({ version: z.literal('1.0') }))
    .min(1)
    .max(LIMITS.messages)
    .describe(
      'A2UI v1.0 messages for one surface: {"version": "1.0", "createSurface": {surfaceId, catalogId, components, dataModel}}, then optional {"version": "1.0", "updateComponents": {surfaceId, components}} or {"version": "1.0", "updateDataModel": {surfaceId, path, value}}.'
    )
}
