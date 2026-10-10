/** The parts of a Nuxt error the error page reads. `status` replaces `statusCode` in Nuxt 4. */
export interface ErrorLike {
  status?: number
  statusCode?: number
  message?: string
  data?: { path?: string } | unknown
}

export interface ErrorView {
  notFound: boolean
  title: string
  description: string
}

/** Maps a Nuxt error to what the error page shows. Unmatched client routes arrive as a 404. */
export function resolveErrorView(error: ErrorLike): ErrorView {
  if ((error.status ?? error.statusCode) === 404) {
    const path = (error.data as { path?: unknown } | undefined)?.path
    return {
      notFound: true,
      title: 'Page not found',
      description: typeof path === 'string'
        ? `There is nothing at ${path}.`
        : 'The page you are looking for does not exist.'
    }
  }
  return {
    notFound: false,
    title: 'Something went wrong',
    description: error.message || 'An unexpected error occurred.'
  }
}
