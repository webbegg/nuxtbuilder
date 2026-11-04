<template>
  <UDashboardPanel id="home">
    <template #header>
      <AppNavbar title="Home" />
    </template>

    <template #body>
      <!-- The day dashboard (greeting, Now / Next, day at a glance, hour grid), from the google-calendar plugin. -->
      <GoogleCalendarAgenda />
    </template>
  </UDashboardPanel>
</template>
