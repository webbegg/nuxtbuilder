<script setup lang="ts">
import generalSettingsSections from '#build/desktop/general-settings-sections'
import {
  changeOpenAtLogin,
  loadOpenAtLogin,
  openAtLoginErrorToast,
  openAtLoginView,
  type LoginItemState
} from '../../utils/open-at-login'

const desktop = useDesktop()
const toast = useToast()

// The OS is the source of truth: read it on open and whenever the window regains focus,
// so a change made in the system settings shows up here.
const state = ref<LoginItemState>()
const saving = ref(false)
const view = computed(() => openAtLoginView(state.value))

async function refresh() {
  state.value = await loadOpenAtLogin(desktop)
}

async function toggle(enabled: boolean) {
  saving.value = true
  try {
    state.value = await changeOpenAtLogin(desktop, enabled)
  } catch (error) {
    console.error('[open-at-login] switch failed', error)
    toast.add(openAtLoginErrorToast())
    await refresh()
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  refresh()
  window.addEventListener('focus', refresh)
})
onBeforeUnmount(() => window.removeEventListener('focus', refresh))

// Sections contributed by plugins (`ctx.addGeneralSettingsSection`), in plugin order.
const sections = generalSettingsSections.map(section => ({
  id: section.id,
  key: section.key,
  component: markRaw(defineAsyncComponent(section.load))
}))

function sectionFailed(id: string, error: unknown) {
  console.error(`[settings] the section of plugin "${id}" failed`, error)
}
</script>

<template>
  <UDashboardPanel id="settings-general">
    <template #header>
      <AppNavbar title="General" />
    </template>

    <template #body>
      <div class="flex max-w-xl flex-col gap-6">
        <div
          v-if="view.visible"
          class="flex flex-col gap-3"
        >
          <USwitch
            :model-value="view.checked"
            :loading="saving"
            :disabled="saving"
            label="Open at login"
            description="Start the app automatically when you log in to your computer."
            @update:model-value="toggle"
          />
          <UAlert
            v-if="view.message"
            color="warning"
            variant="subtle"
            icon="i-lucide-shield-alert"
            :description="view.message"
          />
        </div>

        <NuxtErrorBoundary
          v-for="section in sections"
          :key="section.key"
          @error="sectionFailed(section.id, $event)"
        >
          <component :is="section.component" />
          <template #error>
            <UAlert
              color="error"
              variant="subtle"
              icon="i-lucide-circle-alert"
              title="This section could not be shown."
            />
          </template>
        </NuxtErrorBoundary>

        <p
          v-if="state !== undefined && !view.visible && sections.length === 0"
          class="text-sm text-muted"
        >
          There are no general settings to change here.
        </p>
      </div>
    </template>
  </UDashboardPanel>
</template>
