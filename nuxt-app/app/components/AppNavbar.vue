<script setup lang="ts">
defineProps<{
  title: string
}>()
</script>

<template>
  <!-- Height comes from --ui-header-height (4rem = 64px), matching the native title bar overlay. -->
  <UDashboardNavbar
    :title="title"
    class="drag-region app-navbar"
  >
    <template #right>
      <slot name="right" />
    </template>
  </UDashboardNavbar>
</template>
