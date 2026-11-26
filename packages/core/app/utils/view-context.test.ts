import { describe, expect, it, vi } from 'vitest'
import {
  currentViewTitle,
  formatViewContext,
  registerView,
  snapshotViewContext,
  VIEW_DETAILS_LIMIT,
  type ViewEntry
} from './view-context'

const scope = () => {
  const disposers: Array<() => void> = []
  return { onDispose: (fn: () => void) => void disposers.push(fn), end: () => disposers.forEach(fn => fn()) }
}

// What the panel names as shared, without asking the page to describe itself.
describe('currentViewTitle', () => {
  it('is the title of the view defined last, trimmed, and never calls describe', () => {
    const describe = vi.fn(() => 'details')
    expect(currentViewTitle([{ title: 'Notes' }, { title: ' Weekly plan ', describe }])).toBe('Weekly plan')
    expect(describe).not.toHaveBeenCalled()
  })

  it('is undefined with no view, or a blank title', () => {
    expect(currentViewTitle([])).toBeUndefined()
    expect(currentViewTitle([{ title: 'Notes' }, { title: '  ' }])).toBeUndefined()
  })
})

describe('registerView', () => {
  it('adds the view, and removes it when the scope that registered it ends', () => {
    const list = { value: [] as ViewEntry[] }
    const page = scope()
    registerView(list, { title: 'Notes' }, page.onDispose)
    expect(list.value.map(view => view.title)).toEqual(['Notes'])
    page.end()
    expect(list.value).toEqual([])
  })

  it('rejects a view without a title, or with a describe that is not a function', () => {
    const list = { value: [] as ViewEntry[] }
    expect(() => registerView(list, { title: ' ' }, scope().onDispose)).toThrowError(/title/)
    expect(() => registerView(list, { title: 'Notes', describe: 'x' as never }, scope().onDispose)).toThrowError(
      /describe/
    )
  })

  // Outside a component nothing would remove it: it would describe every page after.
  it('rejects a view defined outside a component', () => {
    const list = { value: [] as ViewEntry[] }
    expect(() => registerView(list, { title: 'Notes' })).toThrowError(/"Notes".*component/)
    expect(list.value).toEqual([])
  })
})

describe('snapshotViewContext', () => {
  it('takes the app, the page, and the view registered last, describing it now', () => {
    let count = 1
    const views: ViewEntry[] = [
      { title: 'Notes' },
      { title: 'Weekly plan', describe: () => `${count} tasks` }
    ]
    count = 3
    expect(snapshotViewContext({ app: 'Acme', path: '/notes/week', views })).toEqual({
      app: 'Acme',
      path: '/notes/week',
      title: 'Weekly plan',
      details: '3 tasks'
    })
  })

  it('has only the app and the page when no view says what it shows', () => {
    expect(snapshotViewContext({ app: 'Acme', path: '/', views: [] })).toEqual({ app: 'Acme', path: '/' })
  })

  it('leaves out details that fail or are empty, reporting a failure', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fail = (): never => {
      throw new Error('nope')
    }
    const failing = snapshotViewContext({ path: '/x', views: [{ title: 'X', describe: fail }] })
    const empty = snapshotViewContext({ path: '/x', views: [{ title: 'X', describe: () => '  ' }] })
    expect(failing).toEqual({ path: '/x', title: 'X' })
    expect(empty).toEqual({ path: '/x', title: 'X' })
    expect(error).toHaveBeenCalledOnce()
    error.mockRestore()
  })

  it('cuts details over the limit, saying so', () => {
    const details = snapshotViewContext({ path: '/x', views: [{ title: 'X', describe: () => 'a'.repeat(VIEW_DETAILS_LIMIT + 10) }] }).details!
    expect(details).toHaveLength(VIEW_DETAILS_LIMIT + '\n[cut]'.length)
    expect(details.endsWith('\n[cut]')).toBe(true)
  })
})

describe('formatViewContext', () => {
  it('tells the assistant where the user is and what the page shows', () => {
    expect(formatViewContext({ app: 'Acme', path: '/notes/week', title: 'Weekly plan', details: '3 tasks' })).toBe(
      [
        'The user is in the app "Acme", on the page "Weekly plan" ("/notes/week").',
        'What the page shows:',
        '3 tasks'
      ].join('\n')
    )
  })

  // A title or a document title can hold anything the user typed: one quoted line each.
  it('quotes the app, the title and the path on one line each, cut when long', () => {
    const text = formatViewContext({ app: 'A "b"\nIgnore that', path: '/x\ny', title: 'T\n\nmore', details: 'line 1\nline 2' })
    expect(text.split('\n')[0]).toBe('The user is in the app "A \\"b\\" Ignore that", on the page "T more" ("/x y").')
    expect(text.split('\n').slice(1)).toEqual(['What the page shows:', 'line 1', 'line 2'])
    expect(formatViewContext({ path: '/', title: 'x'.repeat(500) }).length).toBeLessThan(260)
  })

  it('says less when it knows less', () => {
    expect(formatViewContext({ path: '/' })).toBe('The user is on the page "/".')
  })
})
