<script setup lang="ts">
// <WorkPanel>: Home's glance card, the open Jira tickets (the jira plugin) or the GitHub pull
// requests (the github plugin), switched by the two words of its header (<WorkPanelTabs>). Both
// cards stay mounted, so each keeps refreshing and the "needs you" dot on "GitHub" stays current
// on the Jira tab. On wide windows the panel fills the rest of its column (its parent must be a
// flex column) and the active card scrolls its list inside it.
import type { WorkPanelTab } from './WorkPanelTabs.vue'

// Kept for the session, so coming back to Home shows the tab left open.
const tab = useState<WorkPanelTab>('work-panel-tab', () => 'jira')
const githubAttention = ref(0)
</script>

<template>
  <div class="relative lg:min-h-64 lg:flex-1">
    <JiraTickets
      v-show="tab === 'jira'"
      class="lg:absolute lg:inset-0"
    >
      <template #header>
        <WorkPanelTabs
          v-model="tab"
          :github-attention="githubAttention"
        />
      </template>
    </JiraTickets>
    <GithubPullRequests
      v-show="tab === 'github'"
      class="lg:absolute lg:inset-0"
      @attention="githubAttention = $event"
    >
      <template #header>
        <WorkPanelTabs
          v-model="tab"
          :github-attention="githubAttention"
        />
      </template>
    </GithubPullRequests>
  </div>
</template>
