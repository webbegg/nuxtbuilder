export interface DelayedFlagOptions {
  /** How long a load runs before it is shown, in ms. Default 150: quicker loads never show. */
  delay?: number
  /** How long it stays shown once it is, in ms. Default 400: it does not flash. */
  minimum?: number
}

export interface DelayedFlag {
  /** Whether the load runs. */
  set(loading: boolean): void
  /** Clears the timers: nothing changes any more. */
  stop(): void
}

/**
 * A loading indicator that does not flicker: `onChange(true)` only once a load has run for
 * `delay`, and `onChange(false)` no sooner than `minimum` after that. The logic of
 * `useDelayedLoading`, free of Vue.
 */
export function createDelayedFlag(
  onChange: (shown: boolean) => void,
  { delay = 150, minimum = 400 }: DelayedFlagOptions = {}
): DelayedFlag {
  let loading = false
  let shown = false
  let shownAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const clear = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  const show = (value: boolean): void => {
    shown = value
    if (value) shownAt = Date.now()
    onChange(value)
  }

  return {
    set(value) {
      if (value === loading) return
      loading = value
      clear()
      if (value) {
        if (!shown) timer = setTimeout(() => show(true), delay)
        return
      }
      if (!shown) return
      const left = minimum - (Date.now() - shownAt)
      if (left <= 0) show(false)
      else timer = setTimeout(() => show(false), left)
    },
    stop: clear
  }
}
