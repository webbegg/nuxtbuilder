<script setup lang="ts">
// A run of consecutive tool calls under their summary ("Ran 3 commands, read 2 files"). Open
// while one of them runs; afterwards the user's choice wins.
import type { ToolsData } from '../../conversation'
import ChatToolCall from './ChatToolCall.vue'

const props = defineProps<{ group: ToolsData }>()

const userOpen = ref<boolean>()
const running = computed(() => props.group.tools.some(tool => tool.status === 'running'))
const open = computed(() => userOpen.value ?? running.value)
</script>

<template>
  <UChatTool
    :text="group.summary"
    icon="i-lucide-wrench"
    :loading="running"
    :open="open"
    :ui="{ body: 'whitespace-normal' }"
    data-test="ai-chat-tools"
    @update:open="userOpen = $event"
  >
    <div class="flex flex-col gap-1.5 border-s border-default ps-3">
      <ChatToolCall
        v-for="tool in group.tools"
        :key="tool.id"
        :tool="tool"
      />
    </div>
  </UChatTool>
</template>
