import { describe, expect, it, vi } from 'vitest'
import { formatViewContext, registerView, snapshotViewContext, VIEW_DETAILS_LIMIT, type ViewEntry } from './view-context'

const scope = () => {
  const disposers: Array<() => void> = []
  return { onDispose: (fn: () => void) => void disposers.push(fn), end: () => disposers.forEach(fn => fn()) }
}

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
    expect(() => registerView(list, { title: ' ' })).toThrowError(/title/)
    expect(() => registerView(list, { title: 'Notes', describe: 'x' as never })).toThrowError(/describe/)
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
        'The user is in the app "Acme", on the page "Weekly plan" (/notes/week).',
        'What the page shows:',
        '3 tasks'
      ].join('\n')
    )
  })

  it('says less when it knows less', () => {
    expect(formatViewContext({ path: '/' })).toBe('The user is on the page /.')
  })
})
