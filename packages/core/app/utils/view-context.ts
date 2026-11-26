// Pure module (no `#imports`): runs under plain node vitest.

/** What a page says it shows (`useViewContext().define`). */
export interface ViewEntry {
  /** The view's name, such as "Weekly plan". */
  title: string
  /**
   * What the view shows, as plain text for the assistant, read each time the assistant asks:
   * the open note, the selected rows. Leave out secrets; it is sent to the assistant's provider.
   */
  describe?: () => string | undefined
}

/** Where the user is and what they see, for the assistant panel. */
export interface ViewContextSnapshot {
  /** The app's name. */
  app?: string
  /** The page's path. */
  path: string
  /** The view's title, when the page defines one. */
  title?: string
  /** What the view shows, when it says. */
  details?: string
}

/** The most text a view's `describe()` contributes; longer text is cut. */
export const VIEW_DETAILS_LIMIT = 8000

/**
 * Checks `view` and adds it to `list`; returns the function that removes it. `onDispose` is the
 * registering scope's (`onScopeDispose`): the view goes when the page that defined it unmounts.
 */
export function registerView(
  list: { value: ViewEntry[] },
  view: ViewEntry,
  onDispose?: (remove: () => void) => void
): () => void {
  if (typeof view?.title !== 'string' || view.title.trim() === '') throw new Error('A view context needs a title.')
  if (view.describe !== undefined && typeof view.describe !== 'function') {
    throw new Error(`View context "${view.title}": describe must be a function.`)
  }
  list.value = [...list.value, view]
  const remove = (): void => {
    list.value = list.value.filter(item => item !== view)
  }
  onDispose?.(remove)
  return remove
}

/** The view's details now: trimmed, cut at the limit, or `undefined` when it fails or says nothing. */
function detailsOf(view: ViewEntry): string | undefined {
  let text: string | undefined
  try {
    text = view.describe?.()?.trim()
  } catch (error) {
    console.error(`[view-context] "${view.title}" could not describe itself`, error)
    return undefined
  }
  if (!text) return undefined
  return text.length > VIEW_DETAILS_LIMIT ? `${text.slice(0, VIEW_DETAILS_LIMIT)}\n[cut]` : text
}

/** Where the user is now: the app, the page, and the view defined last (the innermost one). */
export function snapshotViewContext({
  app,
  path,
  views
}: {
  app?: string
  path: string
  views: readonly ViewEntry[]
}): ViewContextSnapshot {
  const view = views.at(-1)
  const details = view && detailsOf(view)
  return {
    ...(app && { app }),
    path,
    ...(view && { title: view.title.trim() }),
    ...(details && { details })
  }
}

/** The snapshot as text for the assistant's instructions. */
export function formatViewContext({ app, path, title, details }: ViewContextSnapshot): string {
  const page = title ? `the page "${title}" (${path})` : `the page ${path}`
  const lines = [app ? `The user is in the app "${app}", on ${page}.` : `The user is on ${page}.`]
  if (details) lines.push('What the page shows:', details)
  return lines.join('\n')
}
