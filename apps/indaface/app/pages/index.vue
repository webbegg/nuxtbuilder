<template>
  <UDashboardPanel id="home">
    <template #header>
      <AppNavbar title="Home" />
    </template>

    <template #body>
      <!-- Today's Google Calendar events, from the google-calendar plugin. -->
      <GoogleCalendarAgenda />
    </template>
  </UDashboardPanel>
</template>
