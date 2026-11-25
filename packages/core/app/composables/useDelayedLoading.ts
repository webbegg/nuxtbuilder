import type { MaybeRefOrGetter, Ref } from 'vue'
import { createDelayedFlag, type DelayedFlagOptions } from '../utils/delayed-flag'

/**
 * Whether to show a loading state for `loading`, without flicker: only once the load has run
 * for `delay` (150 ms), and then for at least `minimum` (400 ms). A quick load shows nothing.
 *
 * ```vue
 * <USkeleton v-if="useDelayedLoading(() => pending).value" class="h-4 w-40" />
 * ```
 */
export function useDelayedLoading(
  loading: MaybeRefOrGetter<boolean>,
  options?: DelayedFlagOptions
): Readonly<Ref<boolean>> {
  const shown = ref(false)
  const flag = createDelayedFlag((value) => {
    shown.value = value
  }, options)
  watch(() => toValue(loading), value => flag.set(value), { immediate: true })
  onScopeDispose(() => flag.stop())
  return readonly(shown)
}
