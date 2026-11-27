import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk'
import type { DesktopActionInfo, DesktopAssistant } from '@nuxtbuilder/kit/main'
import {
  APP_SERVER,
  appToolDefinitions,
  appToolName,
  appToolPermission,
  appToolResult,
  appToolSet,
  MAX_RESULT_LENGTH
} from './app-tools'

const info = (id: string, extra: Partial<DesktopActionInfo> = {}): DesktopActionInfo => {
  const [pluginId, name] = id.split('__') as [string, string]
  return {
    id,
    pluginId,
    name,
    description: `Does ${name}.`,
    readOnly: false,
    input: z.object({ title: z.string() }),
    ...extra
  }
}

const LIST = info('tasks__list', { title: 'List the tasks', readOnly: true, input: z.object({}) })
const ADD = info('tasks__add', { title: 'Add a task' })

const fakeAssistant = (
  actions: DesktopActionInfo[],
  runAction: DesktopAssistant['runAction'] = vi.fn(async () => ({ ok: true }))
): DesktopAssistant => ({
  actions: () => actions,
  runAction,
  commands: () => [],
  runCommand: async () => {},
  pages: [],
  settingsSections: [],
  open: () => true
})

const OPTIONS = { signal: new AbortController().signal, toolUseID: 'tool-1' } as Parameters<CanUseTool>[2]

describe('appToolName', () => {
  it('is the action id under the app server', () => {
    expect(APP_SERVER).toBe('app')
    expect(appToolName('tasks__add')).toBe('mcp__app__tasks__add')
  })
})

describe('appToolResult', () => {
  it('gives the result to the model as JSON text', () => {
    expect(appToolResult({ tasks: [{ title: 'Ship' }] })).toEqual({
      content: [{ type: 'text', text: '{"tasks":[{"title":"Ship"}]}' }]
    })
  })

  it('says null for an action that returns nothing', () => {
    expect(appToolResult(undefined).content[0]!.text).toBe('null')
  })

  it(`cuts a result longer than ${MAX_RESULT_LENGTH} characters, and says so`, () => {
    const text = appToolResult({ text: 'x'.repeat(MAX_RESULT_LENGTH * 2) }).content[0]!.text
    expect(text.length).toBeLessThan(MAX_RESULT_LENGTH + 200)
    expect(text).toMatch(/longer than 20000 characters, so parts were cut/)
  })

  /** The JSON part of a cut result, parsed: the text before the note on its last line. */
  const cutJson = (value: unknown): unknown => {
    const text = appToolResult(value).content[0]!.text
    expect(text.length).toBeLessThanOrEqual(MAX_RESULT_LENGTH + 200)
    const note = text.lastIndexOf('\n[')
    expect(note).toBeGreaterThan(0)
    return JSON.parse(text.slice(0, note))
  }

  it('keeps a cut list valid JSON: its first items, then how many more were cut', () => {
    const tickets = Array.from({ length: 2000 }, (_, index) => ({ key: `IND-${index}`, summary: 'A ticket summary' }))
    const cut = cutJson({ source: 'api', tickets }) as { source: string; tickets: unknown[] }
    expect(cut.source).toBe('api')
    expect(cut.tickets[0]).toEqual({ key: 'IND-0', summary: 'A ticket summary' })
    expect(cut.tickets.at(-1)).toMatch(/^\[\d+ more items cut\]$/)
  })

  it('keeps a cut text valid JSON, cutting the text itself', () => {
    const cut = cutJson({ text: 'x'.repeat(MAX_RESULT_LENGTH * 2) }) as { text: string }
    expect(cut.text.startsWith('xxx')).toBe(true)
    expect(cut.text.endsWith('[cut]')).toBe(true)
  })

  it('keeps an object with very many fields valid JSON', () => {
    const fields = Object.fromEntries(Array.from({ length: 5000 }, (_, index) => [`field${index}`, index]))
    const cut = cutJson(fields) as Record<string, unknown>
    expect(cut.field0).toBe(0)
    expect(Object.values(cut).at(-1)).toMatch(/^\[\d+ more fields cut\]$/)
  })

  it('cuts a long list before the texts and fields of the items it keeps', () => {
    const record = (index: number) => ({
      key: `IND-${index}`,
      summary: 's'.repeat(200),
      ...Object.fromEntries(Array.from({ length: 20 }, (_, field) => [`f${field}`, field]))
    })
    const cut = cutJson({ tickets: Array.from({ length: 2000 }, (_, index) => record(index)) }) as { tickets: unknown[] }
    expect(cut.tickets[0]).toEqual(record(0))
    expect(cut.tickets.length).toBeGreaterThan(20)
  })

  it('keeps a cut text close to the limit', () => {
    const cut = cutJson('x'.repeat(MAX_RESULT_LENGTH * 2)) as string
    expect(cut.length).toBeGreaterThan(MAX_RESULT_LENGTH * 0.9)
  })

  it('cuts very deep data instead of failing', () => {
    let deep: unknown = 'bottom'
    for (let level = 0; level < 3000; level++) deep = { a: deep, pad: 'x'.repeat(10) }
    const result = appToolResult(deep)
    expect(result.isError).toBeUndefined()
    expect(cutJson(deep)).toMatchObject({ a: { a: expect.anything() } })
  })

  it('keeps a field that is itself named [cut]', () => {
    const fields = { '[cut]': 7, ...Object.fromEntries(Array.from({ length: 5000 }, (_, index) => [`f${index}`, index])) }
    const cut = cutJson(fields) as Record<string, unknown>
    expect(cut['[cut]']).toBe(7)
    expect(cut['[cut]*']).toMatch(/more fields cut/)
  })

  it('never splits a character in two', () => {
    const cut = cutJson('\u{1F600}'.repeat(MAX_RESULT_LENGTH)) as string
    expect(cut).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  })

  it('reports a function result as not JSON', () => {
    expect(appToolResult(() => 1)).toMatchObject({ isError: true })
  })

  it('reports a result that is not JSON as a failure', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(appToolResult(cyclic)).toMatchObject({ isError: true })
  })
})

describe('appToolDefinitions', () => {
  it('makes one tool per action, with its id, description, shape and read-only hint', () => {
    const [list, add] = appToolDefinitions(fakeAssistant([LIST, ADD]), [LIST, ADD])
    expect(list).toMatchObject({ name: 'tasks__list', annotations: { readOnlyHint: true, title: 'List the tasks' } })
    expect(list!.description).toContain('Does list.')
    expect(add!.inputSchema).toBe(ADD.input.shape)
    expect(add!.annotations).toMatchObject({ readOnlyHint: false })
  })

  it('runs the action through the host and answers its result', async () => {
    const runAction = vi.fn(async () => ({ added: 'Ship' }))
    const [, add] = appToolDefinitions(fakeAssistant([LIST, ADD], runAction), [LIST, ADD])
    await expect(add!.handler({ title: 'Ship' }, {})).resolves.toEqual({
      content: [{ type: 'text', text: '{"added":"Ship"}' }]
    })
    expect(runAction).toHaveBeenCalledWith('tasks__add', { title: 'Ship' }, { signal: expect.any(AbortSignal) })
  })

  it('stops waiting for an action when the turn stops, and tells the action', async () => {
    let actionSignal: AbortSignal | undefined
    const runAction = vi.fn((_id: string, _input: unknown, options?: { signal?: AbortSignal }) => {
      actionSignal = options?.signal
      return new Promise<never>(() => {})
    })
    const turn = new AbortController()
    const [, add] = appToolDefinitions(fakeAssistant([LIST, ADD], runAction), [LIST, ADD], turn.signal)
    const answer = add!.handler({ title: 'Ship' }, {})
    turn.abort()

    await expect(answer).resolves.toEqual({ content: [{ type: 'text', text: 'The user stopped the reply.' }], isError: true })
    expect(actionSignal).toBe(turn.signal)
  })

  it('answers a failing action with its message, as a tool error', async () => {
    const runAction = vi.fn(async () => {
      throw new Error('The task list is full.')
    })
    const [, add] = appToolDefinitions(fakeAssistant([LIST, ADD], runAction), [LIST, ADD])
    await expect(add!.handler({ title: 'Ship' }, {})).resolves.toEqual({
      content: [{ type: 'text', text: 'The task list is full.' }],
      isError: true
    })
  })
})

describe('appToolSet', () => {
  it('is undefined when the app has no actions', () => {
    expect(appToolSet(fakeAssistant([]))).toBeUndefined()
  })

  it('serves the actions on an SDK MCP server named app', () => {
    const set = appToolSet(fakeAssistant([LIST, ADD]))!
    expect(set.server).toMatchObject({ type: 'sdk', name: 'app' })
    expect(set.actions).toEqual([LIST, ADD])
  })
})

describe('appToolPermission', () => {
  it('allows a read-only action without asking', async () => {
    const ask = vi.fn<CanUseTool>()
    const permission = appToolPermission([LIST, ADD], ask)
    await expect(permission('mcp__app__tasks__list', { a: 1 }, OPTIONS)).resolves.toEqual({
      behavior: 'allow',
      updatedInput: { a: 1 }
    })
    expect(ask).not.toHaveBeenCalled()
  })

  it('asks the user before an action that changes something, naming it', async () => {
    const ask = vi.fn<CanUseTool>(async () => ({ behavior: 'deny', message: 'The user denied this action.' }))
    const permission = appToolPermission([LIST, ADD], ask)
    await expect(permission('mcp__app__tasks__add', { title: 'Ship' }, OPTIONS)).resolves.toEqual({
      behavior: 'deny',
      message: 'The user denied this action.'
    })
    expect(ask).toHaveBeenCalledWith('mcp__app__tasks__add', { title: 'Ship' }, {
      ...OPTIONS,
      title: 'Claude wants to: Add a task (tasks)'
    })
  })

  it('names an action without a title by its name', async () => {
    const ask = vi.fn<CanUseTool>(async () => ({ behavior: 'allow', updatedInput: {} }))
    await appToolPermission([info('tasks__clear')], ask)('mcp__app__tasks__clear', {}, OPTIONS)
    expect(ask.mock.calls[0]![2].title).toBe('Claude wants to: clear (tasks)')
  })

  it.each(['Bash', 'mcp__app__tasks__missing', 'mcp__other__tasks__list'])('denies %s, which is no action of the app', async (name) => {
    const ask = vi.fn<CanUseTool>()
    const result = await appToolPermission([LIST, ADD], ask)(name, {}, OPTIONS)
    expect(result?.behavior).toBe('deny')
    expect(ask).not.toHaveBeenCalled()
  })
})
