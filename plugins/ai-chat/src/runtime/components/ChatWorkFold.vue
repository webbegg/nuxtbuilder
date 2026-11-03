<script setup lang="ts">
// The work before a finished turn's final answer, folded under "Worked for …" (or "Stopped
// after …"): its thinking, interim text, tool calls and errors.
import type { FoldData, ToolsData } from '../../conversation'
import ChatMarkdown from './ChatMarkdown.vue'
import ChatToolGroup from './ChatToolGroup.vue'

defineProps<{ fold: FoldData }>()
</script>

<template>
  <UChatTool
    :text="fold.label"
    icon="i-lucide-list-checks"
    :ui="{ body: 'whitespace-normal text-default' }"
    data-test="ai-chat-fold"
  >
    <div class="flex flex-col gap-2 border-s border-default ps-3">
      <template
        v-for="(part, index) in fold.parts"
        :key="index"
      >
        <ChatMarkdown
          v-if="part.type === 'text'"
          :text="part.text"
        />
        <UChatReasoning
          v-else-if="part.type === 'reasoning'"
          :text="part.text"
        >
          <ChatMarkdown :text="part.text" />
        </UChatReasoning>
        <ChatToolGroup
          v-else-if="part.type === 'data-tools'"
          :group="part.data as ToolsData"
        />
        <UAlert
          v-else-if="part.type === 'data-error'"
          color="error"
          variant="subtle"
          icon="i-lucide-circle-alert"
          title="The reply failed"
          :description="String(part.data)"
        />
      </template>
    </div>
  </UChatTool>
</template>
