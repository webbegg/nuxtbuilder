<script setup lang="ts">
// The branch control of a linked chat that is a git repository: shows the branch the chat
// works on, and switches to a listed branch or creates one from the search text.
import { filterBranches, type BranchList } from '../../workspace'

const props = defineProps<{ list: BranchList, disabled?: boolean }>()
const emit = defineEmits<{ select: [name: string], create: [name: string] }>()

const search = ref('')
const found = computed(() => filterBranches(props.list.branches, search.value))
const items = computed(() =>
  found.value.matches.map(branch => ({
    label: branch.name,
    value: branch.name,
    icon: branch.remote ? 'i-lucide-cloud' : 'i-lucide-git-branch'
  }))
)
const current = computed(() => props.list.current ?? undefined)

function select(name: string | undefined): void {
  if (name && name !== props.list.current) emit('select', name)
}
</script>

<template>
  <USelectMenu
    v-model:search-term="search"
    :model-value="current"
    :items="items"
    value-key="value"
    ignore-filter
    :create-item="found.create ? 'always' : false"
    :search-input="{ placeholder: 'Search or create a branch', icon: 'i-lucide-search' }"
    :placeholder="list.current ? undefined : 'Detached HEAD'"
    icon="i-lucide-git-branch"
    variant="ghost"
    size="sm"
    :disabled="disabled"
    aria-label="Branch"
    data-test="ai-chat-branch"
    @update:model-value="select"
    @create="name => emit('create', name)"
  >
    <template #create-item-label="{ item }">
      Create branch "{{ item }}"
    </template>
  </USelectMenu>
</template>
