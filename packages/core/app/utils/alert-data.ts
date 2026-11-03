export interface AlertDataSource {
  /** Reads the current data through one of the plugin's own channels. */
  read: () => Promise<unknown>
  /** Listens for data the host sends to the open alert (`window.desktop.onAlertData`). */
  subscribe: (listener: (data: unknown) => void) => () => void
  onData: (data: unknown) => void
  onError: (error: unknown) => void
}

/**
 * Keeps an alert page's data current: reads it once through the plugin's channel (a
 * new or reloaded page), then applies each data the host sends. Data the host sent
 * while that first read was pending is newer, so the read result (or its failure) is
 * dropped. Returns the function that stops watching.
 */
export function watchAlertData({ read, subscribe, onData, onError }: AlertDataSource): () => void {
  let pushed = false
  let stopped = false
  const unsubscribe = subscribe((data) => {
    if (stopped) return
    pushed = true
    onData(data)
  })
  read().then(
    (data) => {
      if (!stopped && !pushed) onData(data)
    },
    (error: unknown) => {
      if (!stopped && !pushed) onError(error)
    }
  )
  return () => {
    stopped = true
    unsubscribe()
  }
}
