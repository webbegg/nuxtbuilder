<script setup lang="ts">
// One tool call of a linked chat: its name, its most useful input and its status; expanded,
// its full input and its output.
import type { ToolCall } from '../../conversation'
import { toolDetail, toolLabel, toolStatusIcon, toolTitle } from '../../timeline'

const props = defineProps<{ tool: ToolCall }>()

const failed = computed(() => props.tool.status === 'error' || props.tool.status === 'denied')
</script>

<template>
  <UChatTool
    :text="toolTitle(tool.name)"
    :suffix="toolLabel(tool)"
    :icon="toolStatusIcon(tool.status)"
    :loading="tool.status === 'running'"
    :class="failed && '[&_[data-slot=leadingIcon]]:text-error'"
    data-test="ai-chat-tool"
  >
    <div class="flex flex-col gap-2">
      <pre
        class="overflow-x-auto rounded-md bg-elevated p-2 font-mono text-xs text-default"
        data-test="ai-chat-tool-input"
      >{{ toolDetail(tool) }}</pre>
      <pre
        v-if="tool.output"
        class="max-h-64 overflow-auto rounded-md bg-elevated p-2 font-mono text-xs text-default"
        data-test="ai-chat-tool-output"
      >{{ tool.output }}</pre>
    </div>
  </UChatTool>
</template>
