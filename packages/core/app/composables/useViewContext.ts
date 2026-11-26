import {
  currentViewTitle,
  formatViewContext,
  registerView,
  snapshotViewContext,
  type ViewContextSnapshot,
  type ViewEntry
} from '../utils/view-context'

/**
 * What the user is looking at, for the assistant panel.
 *
 * A page says what it shows with `define({ title, describe })`; the definition lives as long as
 * the component that made it, and the one defined last wins. `describe` is called each time the
 * assistant asks, so it reads the page's state then; leave out secrets, since the text goes to the
 * assistant's provider. The assistant reads `snapshot()` (the app's name, the page's path, and
 * the view) or `text()`, the same as instructions; `title` is the view's title, kept up to date
 * without calling `describe`, so the panel can name what it shares.
 */
export function useViewContext() {
  const views = useState<ViewEntry[]>('view-context', () => [])
  const route = useRoute()

  const snapshot = (): ViewContextSnapshot =>
    snapshotViewContext({
      app: import.meta.client ? document.title || undefined : undefined,
      path: route.path,
      views: views.value
    })

  return {
    define: (view: ViewEntry): (() => void) =>
      registerView(views, markRaw({ ...view }), getCurrentScope() ? onScopeDispose : undefined),
    title: computed(() => currentViewTitle(views.value)),
    snapshot,
    text: (): string => formatViewContext(snapshot())
  }
}
