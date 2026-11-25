import { createConfirmQueue, type ConfirmOptions, type ConfirmQueue } from '../utils/confirm-queue'

/** The app's one queue of questions; `<AppConfirmDialog>` shows them. */
export function useConfirmQueue(): ConfirmQueue {
  return useState<ConfirmQueue>('confirm-queue', () => createConfirmQueue()).value
}

/**
 * Asks the user to confirm, in a dialog the app renders once:
 *
 * ```ts
 * const confirm = useConfirm()
 * if (await confirm({ title: 'Delete the plan?', confirmLabel: 'Delete', color: 'error' })) …
 * ```
 *
 * Resolves `true` when they confirm and `false` when they dismiss it (the cancel button, Escape
 * or a click outside). Questions asked while one is shown wait their turn.
 */
export function useConfirm(): (options: ConfirmOptions) => Promise<boolean> {
  const queue = useConfirmQueue()
  return options => queue.ask(options)
}
