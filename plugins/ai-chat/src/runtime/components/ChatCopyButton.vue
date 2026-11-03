<script setup lang="ts">
// Copies `text` to the clipboard, and shows a check for a moment once it did.
const props = defineProps<{ text: string; label?: string }>()

const appConfig = useAppConfig()
const copied = ref(false)
let reset: ReturnType<typeof setTimeout> | undefined

async function copy(): Promise<void> {
  await navigator.clipboard.writeText(props.text)
  copied.value = true
  clearTimeout(reset)
  reset = setTimeout(() => (copied.value = false), 1500)
}

onBeforeUnmount(() => clearTimeout(reset))
</script>

<template>
  <UTooltip :text="copied ? 'Copied' : (label ?? 'Copy')">
    <UButton
      :icon="copied ? appConfig.ui.icons.copyCheck : appConfig.ui.icons.copy"
      :aria-label="label ?? 'Copy'"
      size="sm"
      color="neutral"
      variant="ghost"
      @click="copy"
    />
  </UTooltip>
</template>
