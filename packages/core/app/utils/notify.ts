import { errorMessage } from '@nuxtbuilder/kit/shared'

/** The toast fields `useNotify()` sets: a subset of Nuxt UI's toast. */
export interface NotifyToast {
  title: string
  description?: string
  color: 'success' | 'error' | 'info'
  icon: string
  actions?: { label: string, icon: string, color: 'neutral', variant: 'outline', onClick: () => void }[]
}

const FALLBACK = 'Something went wrong.'

/**
 * What the user reads of `cause`. An error from the main process arrives as
 * `Error invoking remote method '<channel>': Error: <message>`, and the wrapper means nothing
 * to the user: only `<message>` stays.
 */
export function readableError(cause: unknown): string {
  if (cause === undefined || cause === null) return FALLBACK
  const message = errorMessage(cause)
    .replace(/^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/, '')
    .trim()
  return message || FALLBACK
}

/**
 * A failed action: `title` says what failed and the description why. The why can be copied,
 * whole, for a bug report.
 */
export function errorToast(
  title: string,
  cause: unknown,
  copy: (text: string) => Promise<void>
): NotifyToast {
  if (cause === undefined || cause === null) return { title, color: 'error', icon: 'i-lucide-circle-alert' }
  const description = readableError(cause)
  return {
    title,
    description,
    color: 'error',
    icon: 'i-lucide-circle-alert',
    actions: [
      {
        label: 'Copy error',
        icon: 'i-lucide-copy',
        color: 'neutral',
        variant: 'outline',
        // `copy` reports its own outcome; a failure, even a synchronous one, stops here.
        onClick: () => void Promise.resolve()
          .then(() => copy(`${title}: ${description}`))
          .catch(() => {})
      }
    ]
  }
}

/** A finished action. */
export function successToast(title: string, description?: string): NotifyToast {
  return { title, description, color: 'success', icon: 'i-lucide-circle-check' }
}

/** Something the user should know, neither a success nor a failure. */
export function infoToast(title: string, description?: string): NotifyToast {
  return { title, description, color: 'info', icon: 'i-lucide-info' }
}
