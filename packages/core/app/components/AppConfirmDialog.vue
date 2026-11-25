<script setup lang="ts">
// The dialog `useConfirm()` asks in: rendered once per window, it shows the oldest question
// not answered yet. Closing it any other way (Escape, a click outside) answers "no".
const queue = useConfirmQueue()
const request = shallowRef(queue.current())
// A question queued behind the answered one gets a dialog of its own, focus included. The last
// one keeps its dialog, so that it closes with its animation.
const asked = ref(0)
const unsubscribe = queue.subscribe(() => {
  const next = queue.current()
  if (request.value !== undefined && next !== undefined) asked.value++
  request.value = next
})
onScopeDispose(unsubscribe)

// Answers only the question this dialog shows: a late close event cannot answer the next one.
const answer = (confirmed: boolean): void => queue.answer(confirmed, request.value)

const open = computed({
  get: () => request.value !== undefined,
  set: value => value || answer(false)
})

// Enter answers the focused button: "confirm" for a plain question, "cancel" when confirming
// destroys something, so that it never happens by accident.
const content = {
  'data-test': 'app-confirm',
  'onOpenAutoFocus': (event: Event) => {
    const button = request.value?.color === 'error' ? 'cancel' : 'button'
    const target = (event.target as HTMLElement | null)?.querySelector<HTMLElement>(
      `[data-test="app-confirm-${button}"]`
    )
    if (!target) return
    event.preventDefault()
    target.focus()
  }
}
</script>

<template>
  <UModal
    :key="asked"
    v-model:open="open"
    :title="request?.title"
    :description="request?.description"
    :close="false"
    :content="content"
    :ui="{ content: 'max-w-md', footer: 'justify-end' }"
  >
    <template #footer>
      <UButton
        :label="request?.cancelLabel"
        color="neutral"
        variant="ghost"
        data-test="app-confirm-cancel"
        @click="answer(false)"
      />
      <UButton
        :label="request?.confirmLabel"
        :color="request?.color"
        :icon="request?.icon"
        data-test="app-confirm-button"
        @click="answer(true)"
      />
    </template>
  </UModal>
</template>
