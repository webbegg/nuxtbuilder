import { describe, expect, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import {
  actionId,
  checkDesktopAction,
  defineAction,
  inputProblem,
  MAX_ACTION_ID_LENGTH,
  type DesktopAction
} from './action'
import { fakeDesktopMainContext } from './testing'

const tickets = defineAction({
  name: 'tickets',
  title: 'List my tickets',
  description: 'The Jira tickets assigned to the user that are not done.',
  input: z.object({ limit: z.number().int().positive().optional() }),
  readOnly: true,
  run: ({ limit }) => ({ limit: limit ?? 10 })
})

describe('defineAction', () => {
  it('returns the action unchanged', () => {
    expect(tickets.name).toBe('tickets')
    expect(tickets.run({}, { signal: new AbortController().signal })).toEqual({ limit: 10 })
  })

  it('types run with the schema output', () => {
    defineAction({
      name: 'comment',
      description: 'Comments on a ticket.',
      input: z.object({ key: z.string(), body: z.string() }),
      run: (input) => {
        expectTypeOf(input).toEqualTypeOf<{ key: string; body: string }>()
      }
    })
  })
})

describe('actionId', () => {
  it('joins the plugin id and the name with two underscores', () => {
    expect(actionId('google-calendar', 'agenda')).toBe('google-calendar__agenda')
  })
})

describe('checkDesktopAction', () => {
  const valid = (): DesktopAction => ({ ...tickets })

  it('accepts a valid action', () => {
    expect(() => checkDesktopAction('jira', valid())).not.toThrow()
  })

  it.each([
    ['not an object', 'x', /must be an object/],
    ['a bad name', { ...valid(), name: 'My tickets' }, /invalid action name "My tickets"/],
    ['an empty description', { ...valid(), description: ' ' }, /description must be a non-empty string/],
    ['a non-string title', { ...valid(), title: 3 }, /title must be a string/],
    ['an input without safeParse', { ...valid(), input: { shape: {} } }, /input must be a schema object/],
    ['an input without shape', { ...valid(), input: { safeParse: () => ({}) } }, /input must be a schema object/],
    ['a non-boolean readOnly', { ...valid(), readOnly: 'yes' }, /readOnly must be a boolean/],
    ['a missing run', { ...valid(), run: undefined }, /run must be a function/]
  ])('refuses %s, naming the plugin', (_case, action, message) => {
    expect(() => checkDesktopAction('jira', action)).toThrow(message)
    expect(() => checkDesktopAction('jira', action)).toThrow(/Plugin "jira"/)
  })

  it('refuses a name whose id would be too long for a tool name', () => {
    const name = `a${'b'.repeat(MAX_ACTION_ID_LENGTH)}`
    expect(() => checkDesktopAction('jira', { ...valid(), name })).toThrow(/longer than 54/)
  })
})

describe('inputProblem', () => {
  const input = z.object({ key: z.string(), limit: z.number().optional() })

  it('is undefined for valid input', () => {
    expect(inputProblem(input.safeParse({ key: 'A-1' }))).toBeUndefined()
  })

  it('names each field that failed', () => {
    const problem = inputProblem(input.safeParse({ limit: 'x' }))
    expect(problem).toMatch(/key:/)
    expect(problem).toMatch(/limit:/)
  })

  it('says something for an error without issues', () => {
    expect(inputProblem({ success: false, error: 'nope' })).toBe('nope')
  })
})

describe('fakeDesktopMainContext actions', () => {
  it('records the actions a plugin adds, by name', () => {
    const ctx = fakeDesktopMainContext()
    ctx.addAction(tickets)
    expect([...ctx.actions.keys()]).toEqual(['tickets'])
  })

  it('checks each action, and refuses a name added twice', () => {
    const ctx = fakeDesktopMainContext()
    expect(() => ctx.addAction({ ...tickets, name: 'Bad' })).toThrow(/invalid action name/)
    ctx.addAction(tickets)
    expect(() => ctx.addAction(tickets)).toThrow(/added the action "tickets" twice/)
  })

  it('runs an action with its input checked, as the host does', async () => {
    const ctx = fakeDesktopMainContext()
    ctx.addAction(tickets)
    await expect(ctx.runAction('tickets', { limit: 3 })).resolves.toEqual({ limit: 3 })
    await expect(ctx.runAction('tickets', { limit: -1 })).rejects.toThrow(/invalid input.*limit/i)
    await expect(ctx.runAction('missing', {})).rejects.toThrow(/no action "missing"/)
  })

  it('hands run a signal that aborts when the caller stops, and runs nothing once stopped', async () => {
    const ctx = fakeDesktopMainContext()
    const seen: AbortSignal[] = []
    ctx.addAction(defineAction({ ...tickets, run: (_input, { signal }) => void seen.push(signal) }))
    const controller = new AbortController()

    await ctx.runAction('tickets', {}, { signal: controller.signal })
    expect(seen).toEqual([controller.signal])
    await ctx.runAction('tickets', {})
    expect(seen[1]!.aborted).toBe(false)

    controller.abort()
    await expect(ctx.runAction('tickets', {}, { signal: controller.signal })).rejects.toThrow(/stopped/)
    expect(seen).toHaveLength(2)
  })

  it('gives no assistant unless one is passed', () => {
    expect(fakeDesktopMainContext().assistant).toBeUndefined()
  })
})
