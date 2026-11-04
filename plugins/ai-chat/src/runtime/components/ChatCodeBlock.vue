<script setup lang="ts">
// A code block of a reply, with a copy button. Highlighted by Shiki once it stops streaming,
// in the app's theme colors, which follow the color mode by themselves (`highlight.ts`).
import { highlightCode } from '../../highlight'
import ChatCopyButton from './ChatCopyButton.vue'

const props = defineProps<{ code: string; lang?: string; streaming?: boolean }>()

const highlighted = ref<string>()

// Only the latest request may land: an older one can resolve after a newer one.
let request = 0
watch(
  () => [props.code, props.lang, props.streaming] as const,
  async ([code, lang, streaming]) => {
    const run = ++request
    if (streaming || !lang) {
      highlighted.value = undefined
      return
    }
    try {
      const html = await highlightCode(code, lang)
      if (run === request) highlighted.value = html
    } catch {
      // Keep the plain block.
      if (run === request) highlighted.value = undefined
    }
  },
  { immediate: true }
)
</script>

<template>
  <div
    class="group/code relative my-3 overflow-hidden rounded-md border border-default"
    data-test="ai-chat-code-block"
  >
    <div class="absolute end-1 top-1 opacity-0 transition-opacity group-hover/code:opacity-100 focus-within:opacity-100">
      <ChatCopyButton
        :text="code"
        label="Copy code"
      />
    </div>
    <!-- eslint-disable-next-line vue/no-v-html -- sanitized by DOMPurify in highlightCode -->
    <div
      v-if="highlighted"
      class="overflow-x-auto text-sm [&_pre]:p-3"
      v-html="highlighted"
    />
    <pre
      v-else
      class="overflow-x-auto bg-elevated p-3 text-sm"
    ><code>{{ code }}</code></pre>
  </div>
</template>
