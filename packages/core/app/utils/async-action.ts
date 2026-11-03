import { errorMessage } from '@nuxtbuilder/kit/shared'

/** The refs `useAsyncAction` keeps: whether an action runs, and why the last one failed. */
export interface AsyncActionState {
  busy: { value: boolean }
  error: { value: string | undefined }
}

/**
 * Runs `action` unless one is already running: `busy` is true while it runs, and `error`
 * is cleared when it starts and holds the failure's message if it rejects. An ignored run
 * changes nothing. The logic of `useAsyncAction`, kept free of Vue so it is tested as is.
 */
export async function runAsyncAction(
  state: AsyncActionState,
  action: () => Promise<unknown>
): Promise<void> {
  if (state.busy.value) return
  state.busy.value = true
  state.error.value = undefined
  try {
    await action()
  } catch (cause) {
    state.error.value = errorMessage(cause)
  } finally {
    state.busy.value = false
  }
}
