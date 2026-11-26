<script setup lang="ts">
import assistantPanel from '#build/desktop/assistant-panel'
import { ASSISTANT_PANEL_DEFAULT_WIDTH, resizedAssistantPanelWidth } from '../utils/assistant-panel'

// The app's assistant panel (`ctx.addAssistantPanel`), on the right of every page, shown or
// hidden with the navbar's toggle or ⌘J. It is the shell's own element, not a Nuxt UI dashboard
// sidebar: those all answer the left sidebar's collapse and toggle. Mounted once, and kept mounted
// while hidden, so the plugin's panel keeps its state. Wide windows show it beside the page,
// resizable from its left edge (double-click resets); narrow ones over the page.
const panel = useAssistantPanel()
const label = assistantPanel?.label ?? 'Assistant'

// A load that hangs fails after 15 s, into the error boundary; Try again loads it afresh.
const loadContent = () =>
  assistantPanel ? markRaw(defineAsyncComponent({ loader: assistantPanel.load, timeout: 15_000 })) : undefined
const content = shallowRef(loadContent())

function retry(clearError: () => void) {
  content.value = loadContent()
  clearError()
}

if (assistantPanel) {
  useCommands().register({
    id: 'assistant.toggle',
    label: `Show or hide ${label}`,
    icon: 'i-lucide-panel-right',
    shortcut: 'meta_j',
    whileTyping: true,
    // Not for the assistant: it would hide the panel it answers in.
    assistant: false,
    run: panel.toggle
  })
}

let drag: { startX: number, startWidth: number, remPx: number } | undefined
const dragging = ref(false)

function startResize(event: PointerEvent) {
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  const remPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  drag = { startX: event.clientX, startWidth: panel.width.value, remPx }
  dragging.value = true
}

function resize(event: PointerEvent) {
  if (drag) panel.setWidth(resizedAssistantPanelWidth({ ...drag, x: event.clientX }))
}

function endResize() {
  if (!drag) return
  drag = undefined
  dragging.value = false
  panel.save()
}

function resetWidth() {
  panel.setWidth(ASSISTANT_PANEL_DEFAULT_WIDTH)
  panel.save()
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function contentFailed(error: unknown) {
  console.error(`[assistant] the panel of plugin "${assistantPanel?.id}" failed`, error)
}
</script>

<template>
  <aside
    v-if="content"
    v-show="panel.isOpen.value"
    class="relative flex shrink-0 flex-col border-s border-default bg-default max-lg:fixed max-lg:inset-y-0 max-lg:end-0 max-lg:z-50 max-lg:max-w-full max-lg:shadow-xl"
    :class="{ 'select-none': dragging }"
    :style="{ width: `${panel.width.value}rem` }"
    :aria-label="label"
    data-test="app-assistant-panel"
  >
    <div
      role="separator"
      aria-orientation="vertical"
      :aria-label="`Resize ${label}`"
      class="no-drag absolute inset-y-0 -start-1 z-10 w-2 cursor-col-resize transition-colors hover:bg-primary/20 max-lg:hidden"
      :class="{ 'bg-primary/30': dragging }"
      @pointerdown="startResize"
      @pointermove="resize"
      @pointerup="endResize"
      @pointercancel="endResize"
      @dblclick="resetWidth"
    />

    <!-- Lines up with the pages' navbar (--ui-header-height) and is a window drag region. -->
    <div class="drag-region flex h-(--ui-header-height) shrink-0 items-center gap-2 border-b border-default px-4">
      <span class="truncate font-medium text-highlighted">{{ label }}</span>
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="sm"
        class="ms-auto"
        :aria-label="`Hide ${label}`"
        @click="panel.close()"
      />
    </div>

    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <NuxtErrorBoundary @error="contentFailed">
        <component :is="content" />
        <template #error="{ error, clearError }">
          <UAlert
            class="m-4"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            :title="`${label} could not be shown.`"
            :description="errorMessage(error)"
            :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: () => retry(clearError) }]"
          />
        </template>
      </NuxtErrorBoundary>
    </div>
  </aside>
</template>
