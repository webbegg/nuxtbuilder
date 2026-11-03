<script setup lang="ts">
// The branch mode select of a linked chat that is a git repository: work in the folder as it
// is checked out, or in a worktree of its own. It can change only before the chat's first turn.
import { branchModeItems, type BranchMode } from '../../workspace'

defineProps<{ locked?: boolean, path?: string }>()
const mode = defineModel<BranchMode>({ required: true })
const items = branchModeItems()
const icon = computed(() => items.find(item => item.value === mode.value)?.icon)
</script>

<template>
  <UTooltip
    :text="path
      ? `Worktree: ${path}`
      : locked ? 'Start a new chat to change the branch mode' : 'Work in the folder as it is checked out, or in a worktree of its own'"
  >
    <USelect
      v-model="mode"
      :items="items"
      :icon="icon"
      :disabled="locked"
      variant="ghost"
      size="sm"
      aria-label="Branch mode"
      data-test="ai-chat-branch-mode"
    />
  </UTooltip>
</template>
