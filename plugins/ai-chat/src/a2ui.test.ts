import { describe, expect, it } from 'vitest'
import {
  A2UI_CATALOG_ID,
  actionOf,
  actionOfPrompt,
  actionPrompt,
  actionSummary,
  childScopes,
  failingChecks,
  readPointer,
  resolveValue,
  surfaceOf,
  writePointer,
  type A2uiError
} from './a2ui'

const create = (components: unknown[], dataModel: unknown = {}, extra: Record<string, unknown> = {}) => ({
  version: '1.0',
  createSurface: { surfaceId: 'leave', catalogId: A2UI_CATALOG_ID, components, dataModel, ...extra }
})

// A2UI's own form example, in our catalog.
const FORM = [
  { id: 'root', component: 'Card', title: 'Request leave', children: ['reason', 'notify', 'send'] },
  {
    id: 'reason',
    component: 'Input',
    label: 'Reason',
    value: { '@path': '/form/reason' },
    '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/form/reason' } } }, message: 'Required.' }]
  },
  { id: 'notify', component: 'Checkbox', label: 'Notify team', value: { '@path': '/form/notify' } },
  {
    id: 'send',
    component: 'Button',
    label: 'Send',
    variant: 'primary',
    action: {
      event: {
        name: 'submit_leave',
        userMessage: 'Sent the leave request',
        context: { reason: { '@path': '/form/reason' }, notify: { '@path': '/form/notify' } }
      }
    }
  }
]

/** The errors of `messages`, as `path: message`. */
function errorsOf(messages: unknown[]): string[] {
  const result = surfaceOf({ messages })
  if (!('errors' in result)) throw new Error('expected errors')
  return result.errors.map((error) => `${error.path}: ${error.message}`)
}

describe('surfaceOf', () => {
  it('takes a createSurface with its components and data model', () => {
    const result = surfaceOf({ messages: [create(FORM, { form: { notify: true } })] })
    expect(result).toEqual({
      surface: {
        surfaceId: 'leave',
        catalogId: A2UI_CATALOG_ID,
        components: Object.fromEntries(FORM.map((component) => [component.id, component])),
        dataModel: { form: { notify: true } }
      }
    })
  })

  it('applies later updates to the same surface, in order', () => {
    const result = surfaceOf({
      messages: [
        create([{ id: 'root', component: 'Text', text: 'Draft' }], { a: 1, b: { c: 2 } }),
        { version: '1.0', updateComponents: { surfaceId: 'leave', components: [{ id: 'root', component: 'Text', text: 'Final' }] } },
        { version: '1.0', updateDataModel: { surfaceId: 'leave', path: '/b/c', value: 3 } },
        { version: '1.0', updateDataModel: { surfaceId: 'leave', path: '/a', value: null } }
      ]
    })
    expect(result).toMatchObject({
      surface: { components: { root: { text: 'Final' } }, dataModel: { b: { c: 3 } } }
    })
  })

  it('reports errors in A2UI\'s format, with the path of the offending value', () => {
    const result = surfaceOf({ messages: [create([{ id: 'root', component: 'Marquee' }])] })
    expect(result).toEqual({
      errors: [
        {
          code: 'VALIDATION_FAILED',
          surfaceId: 'leave',
          path: '/messages/0/createSurface/components/0/component',
          message: expect.stringContaining('Unknown component "Marquee"')
        } satisfies A2uiError
      ]
    })
  })

  it('wants version 1.0, a createSurface first, our catalog, and one surface', () => {
    expect(errorsOf([{ version: '0.9', createSurface: {} }])[0]).toMatch(/^\/messages\/0\/version: /)
    expect(errorsOf([{ version: '1.0', updateComponents: { surfaceId: 'leave', components: [] } }])[0]).toMatch(
      /createSurface/
    )
    expect(errorsOf([create(FORM, {}, { catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json' })])[0]).toMatch(
      /^\/messages\/0\/createSurface\/catalogId: /
    )
    expect(errorsOf([create(FORM), create(FORM)])[0]).toMatch(/^\/messages\/1: .*one surface/)
    expect(errorsOf([create(FORM), { version: '1.0', deleteSurface: { surfaceId: 'leave' } }])[0]).toMatch(/^\/messages\/1: /)
    expect(
      errorsOf([create(FORM), { version: '1.0', updateDataModel: { surfaceId: 'other', value: {} } }])[0]
    ).toMatch(/^\/messages\/1\/updateDataModel\/surfaceId: /)
  })

  it('wants a root, existing children, no cycle and no deeper than 10', () => {
    expect(errorsOf([create([{ id: 'main', component: 'Text', text: 'x' }])])[0]).toMatch(/root/)
    expect(errorsOf([create([{ id: 'root', component: 'Column', children: ['gone'] }])])[0]).toMatch(
      /^\/messages\/0\/createSurface\/components\/0\/children: .*"gone"/
    )
    expect(
      errorsOf([
        create([
          { id: 'root', component: 'Column', children: ['a'] },
          { id: 'a', component: 'Column', children: ['root'] }
        ])
      ])[0]
    ).toMatch(/cycle/)
    const deep = Array.from({ length: 12 }, (_, index) => ({
      id: index === 0 ? 'root' : `c${index}`,
      component: 'Column',
      children: index === 11 ? [] : [`c${index + 1}`]
    }))
    expect(errorsOf([create(deep)])[0]).toMatch(/deeper than 10/)
  })

  it('caps the components and the data model', () => {
    const many = [
      { id: 'root', component: 'Column', children: [] },
      ...Array.from({ length: 100 }, (_, index) => ({ id: `t${index}`, component: 'Separator' }))
    ]
    expect(errorsOf([create(many)])[0]).toMatch(/100 components/)
    expect(errorsOf([create(FORM, { big: 'x'.repeat(20_001) })])[0]).toMatch(/^\/messages\/0\/createSurface\/dataModel: /)
  })

  it('wants identifier ids, unique in a message', () => {
    expect(errorsOf([create([{ id: 'root', component: 'Column', children: ['send-button'] }, { id: 'send-button', component: 'Separator' }])])).toContainEqual(
      expect.stringMatching(/^\/messages\/0\/createSurface\/components\/1\/id: /)
    )
    expect(errorsOf([create([...FORM, FORM[2]])])).toContainEqual(expect.stringMatching(/^\/messages\/0\/createSurface\/components\/4\/id: .*twice/))
  })

  it('checks every prop against the catalog', () => {
    const errors = errorsOf([
      create([
        { id: 'root', component: 'Column', children: ['a', 'b', 'c'] },
        { id: 'a', component: 'Alert', title: 'Hi', colour: 'red' },
        { id: 'b', component: 'Input', label: 'Name', value: 'typed' },
        { id: 'c', component: 'Badge', label: 7 }
      ])
    ])
    expect(errors).toContainEqual(expect.stringMatching(/^\/messages\/0\/createSurface\/components\/1\/colour: /))
    expect(errors).toContainEqual(expect.stringMatching(/^\/messages\/0\/createSurface\/components\/2\/value: /))
    expect(errors).toContainEqual(expect.stringMatching(/^\/messages\/0\/createSurface\/components\/3\/label: /))
  })

  it('refuses unknown directives, undeclared functions and unsafe patterns', () => {
    const text = (value: unknown) => [create([{ id: 'root', component: 'Text', text: value }])]
    expect(errorsOf(text({ '@pathh': '/a' }))[0]).toMatch(/^\/messages\/0\/createSurface\/components\/0\/text: .*@pathh/)
    expect(errorsOf(text({ '@call': 'fetch', args: {} }))[0]).toMatch(/"fetch"/)
    expect(errorsOf(text({ '@call': 'length', args: { value: 'a', size: 2 } }))[0]).toMatch(/size/)
  })

  it('takes only app pages and https pages as links', () => {
    const link = (to: string) => [create([{ id: 'root', component: 'Link', label: 'Go', to }])]
    expect(surfaceOf({ messages: link('/tasks') })).toHaveProperty('surface')
    expect(surfaceOf({ messages: link('https://nuxt.com') })).toHaveProperty('surface')
    expect(errorsOf(link('javascript:alert(1)'))[0]).toMatch(/^\/messages\/0\/createSurface\/components\/0\/to: /)
  })

  it('takes a batch behind a proxy, as Vue holds the tool input in the page', () => {
    const reactive = <T extends object>(value: T): T =>
      new Proxy(value, { get: (target, key) => { const item = Reflect.get(target, key); return typeof item === 'object' && item !== null ? reactive(item) : item } })
    expect(surfaceOf(reactive({ messages: [create(FORM, { form: { notify: true } })] }))).toHaveProperty('surface')
  })

  it('wants a tree: no child listed twice or under two parents, so checking it stays linear', () => {
    const shared = [
      { id: 'root', component: 'Column', children: ['a', 'b'] },
      { id: 'a', component: 'Column', children: ['leaf'] },
      { id: 'b', component: 'Column', children: ['leaf'] },
      { id: 'leaf', component: 'Separator' }
    ]
    expect(errorsOf([create(shared)])).toContainEqual(expect.stringMatching(/components\/2\/children: .*"leaf".*parent/))
    expect(errorsOf([create([{ id: 'root', component: 'Column', children: ['x', 'x'] }, { id: 'x', component: 'Separator' }])])[0]).toMatch(
      /twice/
    )

    // 50 shared children a level, 9 levels: exponential to walk without the tree rule.
    const fan = Array.from({ length: 10 }, (_, level) => ({
      id: level === 0 ? 'root' : `c${level}`,
      component: 'Column',
      children: level === 9 ? [] : Array(50).fill(`c${level + 1}`)
    }))
    const started = performance.now()
    expect(surfaceOf({ messages: [create(fan)] })).toHaveProperty('errors')
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('keeps what a surface draws bounded: no template inside a template, at most 1000 nodes', () => {
    const nested = [
      { id: 'root', component: 'Column', children: { componentId: 'outer', path: '/a' } },
      { id: 'outer', component: 'Column', children: { componentId: 'inner', path: '/a' } },
      { id: 'inner', component: 'Text', text: 'x' }
    ]
    expect(errorsOf([create(nested, { a: [1, 2] })])).toContainEqual(expect.stringMatching(/components\/1\/children: .*template/))

    const wide = [
      { id: 'root', component: 'Column', children: ['l1', 'l2'] },
      ...['l1', 'l2'].map((id) => ({ id, component: 'Column', children: { componentId: `${id}_row`, path: '/rows' } })),
      ...['l1', 'l2'].flatMap((id) => [
        { id: `${id}_row`, component: 'Row', children: Array.from({ length: 5 }, (_, index) => `${id}_c${index}`) },
        ...Array.from({ length: 5 }, (_, index) => ({ id: `${id}_c${index}`, component: 'Text', text: { '@path': 'v' } }))
      ])
    ]
    expect(errorsOf([create(wide, { rows: Array.from({ length: 100 }, () => ({ v: 'x' })) })])).toContainEqual(
      expect.stringMatching(/1000/)
    )
  })

  it('caps what a surface costs to draw: text, table cells and checks, counting template rows', () => {
    const rowsOf = (count: number) => Array.from({ length: count }, () => ({}))
    const repeated = (component: Record<string, unknown>, dataModel: Record<string, unknown>) => [
      create(
        [
          { id: 'root', component: 'Column', children: { componentId: 'row', path: '/rows' } },
          { id: 'row', component: 'Column', children: ['a', 'b', 'c', 'd'] },
          ...['a', 'b', 'c', 'd'].map((id) => ({ id, ...component }))
        ],
        { rows: rowsOf(100), ...dataModel }
      )
    ]
    const table = { component: 'Table', columns: Array.from({ length: 8 }, (_, index) => ({ key: `k${index}`, label: 'L' })), rows: { '@path': '/big' } }
    expect(errorsOf(repeated(table, { big: rowsOf(100) }))).toContainEqual(expect.stringMatching(/table cells/))
    expect(errorsOf(repeated({ component: 'Text', text: '- a\n'.repeat(1000) }, {}))).toContainEqual(expect.stringMatching(/characters of text/))
    const calls = { '@call': 'and', args: { values: Array.from({ length: 50 }, () => ({ '@call': 'required', args: { value: 1 } })) } }
    expect(errorsOf(repeated({ component: 'Text', text: 'x', '@checks': [{ condition: calls, message: 'm' }] }, {}))).toContainEqual(
      expect.stringMatching(/checks/)
    )
  })

  it('refuses data paths that would build huge arrays, or write an array\'s length', () => {
    const update = (path: string, value: unknown = 1) => [
      create(FORM, { a: [1] }),
      { version: '1.0', updateDataModel: { surfaceId: 'leave', path, value } }
    ]
    const started = performance.now()
    expect(errorsOf(update('/x/200000000'))[0]).toMatch(/^\/messages\/1\/updateDataModel\/path: /)
    expect(errorsOf(update('/a/4294967294'))[0]).toMatch(/^\/messages\/1\/updateDataModel\/path: /)
    expect(errorsOf(update('/a/length/b'))[0]).toMatch(/^\/messages\/1\/updateDataModel\/path: /)
    expect(performance.now() - started).toBeLessThan(500)
    expect(surfaceOf({ messages: update('/a/1', 2) })).toMatchObject({ surface: { dataModel: { a: [1, 2] } } })
  })

  it('answers with errors, never a throw or a long wait, for hostile sizes', () => {
    let deep: unknown = 'x'
    for (let level = 0; level < 3000; level++) deep = [deep]
    expect(surfaceOf({ messages: [create([{ id: 'root', component: 'Text', text: deep }])] })).toHaveProperty('errors')

    const started = performance.now()
    const many = Array.from({ length: 100_000 }, (_, index) => ({ id: `t${index}`, component: 'Separator' }))
    expect(surfaceOf({ messages: [create(many)] })).toHaveProperty('errors')
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('has no regex: a pattern the model writes could freeze the page', () => {
    expect(errorsOf([create([{ id: 'root', component: 'Text', text: { '@call': 'regex', args: { value: 'a', pattern: 'a' } } }])])[0]).toMatch(
      /Unknown function "regex"/
    )
  })

  it('points an unknown prop\'s error at the prop, and allows the @catalogId and @metadata mixins', () => {
    expect(errorsOf([create([{ id: 'root', component: 'Text', text: 'a', color: 'red' }])])[0]).toMatch(
      /^\/messages\/0\/createSurface\/components\/0\/color: /
    )
    const mixins = { id: 'root', component: 'Text', text: 'a', '@catalogId': A2UI_CATALOG_ID, '@metadata': { source: 'jira' } }
    expect(surfaceOf({ messages: [create([mixins])] })).toHaveProperty('surface')
  })

  it('refuses what is no batch', () => {
    expect(surfaceOf(undefined)).toHaveProperty('errors')
    expect(surfaceOf({ messages: [] })).toHaveProperty('errors')
  })
})

describe('JSON Pointers', () => {
  it('reads and writes nested values, creating what is missing', () => {
    const model: Record<string, unknown> = { list: [{ name: 'a' }], 'a/b': 1 }
    expect(readPointer(model, '/list/0/name')).toBe('a')
    expect(readPointer(model, '/a~1b')).toBe(1)
    expect(readPointer(model, '/')).toBe(model)
    expect(readPointer(model, '/missing/x')).toBeUndefined()
    writePointer(model, '/form/reason', 'Holiday')
    writePointer(model, '/list/0/name', 'b')
    writePointer(model, '/a~1b', null)
    expect(model).toEqual({ list: [{ name: 'b' }], form: { reason: 'Holiday' } })
  })

  it('can keep arrays from growing, as inputs do: a template draws what was checked', () => {
    const model: Record<string, unknown> = { list: ['a'] }
    expect(writePointer(model, '/list/1', 'b', { grow: false })).toBe(false)
    expect(writePointer(model, '/fresh/0', 'b', { grow: false })).toBe(false)
    expect(writePointer(model, '/list/0', 'z', { grow: false })).toBe(true)
    expect(model).toEqual({ list: ['z'] })
  })

  it('never writes through a prototype key', () => {
    const model: Record<string, unknown> = {}
    writePointer(model, '/__proto__/polluted', true)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('resolveValue', () => {
  const model = { form: { email: 'ana@example.com', name: '' }, items: [{ title: 'One' }] }

  it('resolves literals, absolute paths and paths relative to a template item', () => {
    expect(resolveValue('Hi', model)).toBe('Hi')
    expect(resolveValue({ '@path': '/form/email' }, model)).toBe('ana@example.com')
    expect(resolveValue({ '@path': 'title' }, model, '/items/0')).toBe('One')
  })

  it('calls the catalog functions', () => {
    const call = (name: string, args: Record<string, unknown>) => resolveValue({ '@call': name, args }, model)
    expect(call('required', { value: { '@path': '/form/name' } })).toBe(false)
    expect(call('required', { value: false })).toBe(true)
    expect(call('email', { value: { '@path': '/form/email' } })).toBe(true)
    expect(call('length', { value: 'abc', min: 1, max: 2 })).toBe(false)
    expect(call('email', { value: `a@${'.'.repeat(20_000)}` })).toBe(false)
    expect(call('and', { values: [true, { '@call': 'not', args: { value: false } }] })).toBe(true)
    expect(call('or', { values: [false, ''] })).toBe(false)
  })

  it('lists the failing checks\' messages', () => {
    const checks = [
      { condition: { '@call': 'required', args: { value: { '@path': '/form/name' } } }, message: 'Name is required.' },
      { condition: { '@call': 'email', args: { value: { '@path': '/form/email' } } }, message: 'Not an email.' }
    ]
    expect(failingChecks(checks, model)).toEqual(['Name is required.'])
  })
})

describe('childScopes', () => {
  it('lists children by id in the same scope, or one per item of a template', () => {
    const model = { rows: [{ a: 1 }, { a: 2 }] }
    expect(childScopes(['x', 'y'], model, '/p')).toEqual([
      { id: 'x', scope: '/p' },
      { id: 'y', scope: '/p' }
    ])
    expect(childScopes({ componentId: 'row', path: '/rows' }, model, '')).toEqual([
      { id: 'row', scope: '/rows/0' },
      { id: 'row', scope: '/rows/1' }
    ])
  })

  it('draws at most 100 items of a template', () => {
    const model = { rows: Array.from({ length: 150 }, () => ({})) }
    expect(childScopes({ componentId: 'row', path: '/rows' }, model, '')).toHaveLength(100)
  })
})

describe('actions', () => {
  const button = FORM[3] as Parameters<typeof actionOf>[0]['button']

  it('builds the A2UI action of a button, its context read from the data model', () => {
    const action = actionOf({
      surfaceId: 'leave',
      button,
      model: { form: { reason: 'Holiday', notify: true } },
      at: Date.UTC(2026, 10, 26, 10)
    })
    expect(action).toEqual({
      version: '1.0',
      action: {
        name: 'submit_leave',
        surfaceId: 'leave',
        sourceComponentId: 'send',
        timestamp: '2026-11-26T10:00:00.000Z',
        userMessage: 'Sent the leave request',
        context: { reason: 'Holiday', notify: true }
      }
    })
  })

  it('sends it as a message that reads as the button the user pressed, and carries the action', () => {
    const action = actionOf({ surfaceId: 'leave', button, model: { form: { reason: 'Holiday' } }, at: 0 })
    // The label, not the userMessage: what the user clicks is what they say (ADR 0011).
    const prompt = actionPrompt(action, 'Send')
    expect(prompt.startsWith('Send\n\n```a2ui-action\n')).toBe(true)
    expect(actionOfPrompt(prompt)).toEqual({ text: 'Send', action })
  })

  it('sums up the values an action sent, as the chat shows them', () => {
    const action = actionOf({
      surfaceId: 'leave',
      button,
      model: { form: { reason: 'Holiday', notify: true } },
      at: 0
    })
    expect(actionSummary(action)).toEqual([
      ['reason', 'Holiday'],
      ['notify', 'true']
    ])
  })

  it('reads no action from an ordinary message or a broken block', () => {
    expect(actionOfPrompt('Hello')).toBeUndefined()
    expect(actionOfPrompt('Hi\n\n```a2ui-action\n{oops\n```')).toBeUndefined()
    expect(actionOfPrompt('Hi\n\n```a2ui-action\n{"version":"1.0"}\n```')).toBeUndefined()
  })
})
