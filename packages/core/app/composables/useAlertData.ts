import type { DesktopChannel } from '#build/desktop/channels'
import { watchAlertData } from '../utils/alert-data'

/**
 * The data of the plugin's alert page, kept current: read once through `channel` (one
 * of the plugin's own channels, which returns the data the alert was opened with), then
 * replaced by each data the host sends with `alerts.open` or `alerts.update`. Outside
 * the desktop shell both stay `undefined`. Ordering logic lives in `watchAlertData`.
 */
export function useAlertData<T>(channel: DesktopChannel) {
  const data = shallowRef<T>()
  const error = shallowRef<unknown>()
  let stop: (() => void) | undefined

  onMounted(() => {
    const desktop = useDesktop()
    if (!desktop) return
    stop = watchAlertData({
      read: () => desktop.invoke(channel),
      subscribe: listener => desktop.onAlertData(listener),
      onData: (value) => {
        data.value = value as T
        error.value = undefined
      },
      onError: (failure) => {
        error.value = failure
      }
    })
  })
  onBeforeUnmount(() => stop?.())

  return { data, error }
}
