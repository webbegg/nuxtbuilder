<script setup lang="ts">
// The access mode select of a linked chat's prompt: how much Claude may do without asking.
import type { AccessMode } from '../../access'
import { accessItems } from '../../linking'

const access = defineModel<AccessMode>({ required: true })
const items = accessItems()
const icon = computed(() => items.find(item => item.value === access.value)?.icon)
</script>

<template>
  <USelect
    v-model="access"
    :items="items"
    :icon="icon"
    variant="ghost"
    size="sm"
    aria-label="Access mode"
    data-test="ai-chat-access"
  />
</template>
