<script setup lang="ts">
// Home: the greeting for the time of day and today's date in the bar, then the day dashboard.
import { greeting } from '@nuxtbuilder/plugin-google-calendar/day-view'

const REFRESH_MS = 60_000

const date = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
const now = ref(Date.now())
const title = computed(() => `${greeting(now.value)} · ${date.format(now.value)}`)

let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, REFRESH_MS)
})
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <UDashboardPanel id="home">
    <template #header>
      <AppNavbar :title="title" />
    </template>

    <template #body>
      <!-- The day dashboard (Now / Next, hour grid) from the google-calendar plugin, with the Jira
           tickets and GitHub pull requests (<WorkPanel>) in place of its day at a glance, shown even
           when signed out of Google. The planner plugin makes their rows draggable onto the hour
           grid's free spots, where it draws the plan. -->
      <GoogleCalendarAgenda>
        <template #glance>
          <PlannerDragSource class="flex flex-col lg:min-h-64 lg:flex-1">
            <WorkPanel />
          </PlannerDragSource>
        </template>
        <template #grid-overlay="{ spots }">
          <PlannerOverlay :spots="spots" />
        </template>
      </GoogleCalendarAgenda>
    </template>
  </UDashboardPanel>
</template>
