/** What `useConfirm()` asks: a question, and how its two buttons read. */
export interface ConfirmOptions {
  title: string
  description?: string
  /** The confirming button. Default: "Confirm". */
  confirmLabel?: string
  /** The dismissing button. Default: "Cancel". */
  cancelLabel?: string
  /** `error` for a destructive action: the confirming button turns red. Default: `primary`. */
  color?: 'primary' | 'error'
  /** An icon on the confirming button, such as `i-lucide-trash-2`. */
  icon?: string
}

/** A question being shown, with its defaults filled in. */
export type ConfirmRequest = Required<Omit<ConfirmOptions, 'description' | 'icon'>>
  & Pick<ConfirmOptions, 'description' | 'icon'>

export interface ConfirmQueue {
  /** Asks `options`; resolves `true` when the user confirms, `false` when they dismiss it. */
  ask(options: ConfirmOptions): Promise<boolean>
  /** The question being shown, if any: the oldest one not answered yet. */
  current(): ConfirmRequest | undefined
  /**
   * Answers the shown question. Nothing happens when none is shown, or when `request` is given
   * and is no longer the shown one: a late close event of a dialog cannot answer the next.
   */
  answer(confirmed: boolean, request?: ConfirmRequest): void
  /** Calls `listener` each time the shown question changes, until the returned function runs. */
  subscribe(listener: () => void): () => void
}

/**
 * The questions `useConfirm()` asks, one at a time: a question asked while another is shown
 * waits for it to be answered. Free of Vue, so it is tested as is; the confirm dialog shows
 * `current()`.
 */
export function createConfirmQueue(): ConfirmQueue {
  const pending: { request: ConfirmRequest, resolve: (confirmed: boolean) => void }[] = []
  const listeners = new Set<() => void>()
  const changed = (): void => listeners.forEach(listener => listener())

  return {
    ask(options) {
      const title = options.title?.trim()
      if (!title) throw new Error('A confirmation needs a title.')
      const request: ConfirmRequest = {
        title,
        description: options.description,
        confirmLabel: options.confirmLabel ?? 'Confirm',
        cancelLabel: options.cancelLabel ?? 'Cancel',
        color: options.color ?? 'primary',
        icon: options.icon
      }
      return new Promise((resolve) => {
        pending.push({ request, resolve })
        if (pending.length === 1) changed()
      })
    },
    current: () => pending[0]?.request,
    answer(confirmed, request) {
      const shown = pending[0]
      if (!shown || (request !== undefined && request !== shown.request)) return
      pending.shift()
      shown.resolve(confirmed)
      changed()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}
