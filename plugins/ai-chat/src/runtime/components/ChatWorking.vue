<script setup lang="ts">
// The working indicator: how long Claude has been working on the turn, ticking every second.
import { formatElapsed } from '../../reply'

const props = defineProps<{ startedAt: number }>()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  now.value = Date.now()
  timer = setInterval(() => (now.value = Date.now()), 1000)
})
onBeforeUnmount(() => clearInterval(timer))

const text = computed(() => `Working for ${formatElapsed(now.value - props.startedAt)}`)
</script>

<template>
  <UChatShimmer
    :text="text"
    class="text-sm"
    data-test="ai-chat-working"
  />
</template>
