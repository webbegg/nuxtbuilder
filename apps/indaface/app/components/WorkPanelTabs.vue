<script lang="ts">
export type WorkPanelTab = 'jira' | 'github'
</script>

<script setup lang="ts">
// <WorkPanelTabs>: the header of Home's glance card, the words "Jira" and "GitHub" with the
// inactive one muted, and a dot on "GitHub" while `githubAttention` pull requests need the user.
defineProps<{ githubAttention: number }>()
const tab = defineModel<WorkPanelTab>({ required: true })

const TABS: Array<{ key: WorkPanelTab, label: string }> = [
  { key: 'jira', label: 'Jira' },
  { key: 'github', label: 'GitHub' }
]
</script>

<template>
  <div
    class="flex items-baseline gap-4"
    role="tablist"
  >
    <button
      v-for="t in TABS"
      :key="t.key"
      type="button"
      role="tab"
      :aria-selected="tab === t.key"
      class="relative text-base font-semibold transition-colors"
      :class="tab === t.key ? 'text-highlighted' : 'text-dimmed hover:text-muted'"
      :data-test="`work-panel-tab-${t.key}`"
      @click="tab = t.key"
    >
      {{ t.label }}
      <span
        v-if="t.key === 'github' && githubAttention > 0"
        class="absolute -end-2.5 top-0 size-2 rounded-full bg-primary"
        :title="`${githubAttention} pull request${githubAttention === 1 ? ' needs' : 's need'} you`"
        data-test="work-panel-attention"
      />
    </button>
  </div>
</template>
