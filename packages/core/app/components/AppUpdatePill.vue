<script setup lang="ts">
// The update notice (`desktop.updates`): once the host finds a newer published release, a pill
// that opens its page in the system browser. Hidden otherwise, and outside Electron.
import { followUpdate } from '../utils/update'

const desktop = useDesktop()
const state = ref<DesktopUpdateState>({ status: 'idle' })

let stop = (): void => {}
onMounted(() => {
  stop = followUpdate(desktop, next => (state.value = next))
})
onBeforeUnmount(() => stop())

const version = computed(() => (state.value.status === 'available' ? state.value.version : undefined))
</script>

<template>
  <UTooltip
    v-if="version"
    text="Opens the release page to download it"
  >
    <UButton
      :label="`Update to ${version}`"
      icon="i-lucide-circle-arrow-down"
      color="primary"
      variant="soft"
      size="sm"
      data-test="app-update"
      @click="desktop?.openUpdate()"
    />
  </UTooltip>
</template>
