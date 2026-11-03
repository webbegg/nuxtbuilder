import { runAsyncAction } from '../utils/async-action'

/**
 * One action that takes time, for Settings sections and alert pages. `run(action)` runs it
 * unless a run is under way (a double click does not start it twice), `busy` is true while
 * it runs, and `error` holds the message of the last failure until the next run starts.
 * `error` is writable, so the page can also show other failures in the same place.
 */
export function useAsyncAction() {
  const busy = ref(false)
  const error = ref<string>()
  const run = (action: () => Promise<unknown>): Promise<void> =>
    runAsyncAction({ busy, error }, action)
  return { run, busy: readonly(busy), error }
}
