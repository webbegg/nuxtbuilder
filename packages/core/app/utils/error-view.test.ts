import { describe, expect, it } from 'vitest'
import { resolveErrorView } from './error-view'

describe('resolveErrorView', () => {
  it('describes an unknown route as not found and echoes the path', () => {
    const view = resolveErrorView({ status: 404, data: { path: '/nope' } })
    expect(view).toEqual({
      notFound: true,
      title: 'Page not found',
      description: 'There is nothing at /nope.'
    })
  })

  it('accepts the legacy statusCode field', () => {
    expect(resolveErrorView({ statusCode: 404 }).notFound).toBe(true)
  })

  it('falls back to a generic not-found description without a path', () => {
    expect(resolveErrorView({ status: 404 }).description).toBe('The page you are looking for does not exist.')
  })

  it('shows other errors with their own message', () => {
    expect(resolveErrorView({ status: 500, message: 'boom' })).toEqual({
      notFound: false,
      title: 'Something went wrong',
      description: 'boom'
    })
  })

  it('uses a generic message when the error carries none', () => {
    expect(resolveErrorView({}).description).toBe('An unexpected error occurred.')
  })
})
