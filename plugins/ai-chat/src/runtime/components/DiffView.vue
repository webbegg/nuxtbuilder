<script setup lang="ts">
// A unified diff, line by line: added lines in the success color, removed ones in the error
// color, hunk headers in the info color. Styled with Nuxt UI's semantic utilities only.
import { diffLines, type DiffLineKind } from '../../diff-lines'

const props = defineProps<{ text: string }>()

const lines = computed(() => diffLines(props.text))

const LINE_CLASSES: Record<DiffLineKind, string> = {
  add: 'bg-success/10 text-success',
  del: 'bg-error/10 text-error',
  hunk: 'text-info',
  meta: 'text-muted',
  context: 'text-default'
}
</script>

<template>
  <div
    class="max-h-96 overflow-auto border-t border-default py-1.5 font-mono text-xs leading-normal select-text"
    data-test="ai-chat-diff"
  >
    <div
      v-if="lines.length === 0"
      class="px-3 text-muted"
    >
      No textual changes.
    </div>
    <div
      v-for="(line, index) in lines"
      v-else
      :key="index"
      class="w-max min-w-full whitespace-pre px-3"
      :class="LINE_CLASSES[line.kind]"
      :data-kind="line.kind"
    >
      {{ line.text || ' ' }}
    </div>
  </div>
</template>
