// Pure module (no `#imports`): runs under plain node vitest.

/**
 * Follows the update notice's state (`desktop.updates`): calls `set` with the current state, then
 * with each new one the host pushes. A state pushed while the current one is asked for is newer,
 * so it wins over the answer. Returns the function that stops following. Outside Electron there
 * is no update notice.
 */
export function followUpdate(
  desktop: Pick<DesktopApi, 'getUpdate' | 'onUpdate'> | undefined,
  set: (state: DesktopUpdateState) => void
): () => void {
  if (!desktop) return () => {}
  let pushed = false
  const unsubscribe = desktop.onUpdate((state) => {
    pushed = true
    set(state)
  })
  desktop.getUpdate().then((state) => {
    if (!pushed) set(state)
  }, () => {
    // The pill stays hidden: it shows only an update the host found.
  })
  return unsubscribe
}
