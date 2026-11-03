<script setup lang="ts">
// An action Claude asks to take in a linked chat: the command or file change, with Allow and
// Deny. The card goes away once the main module says the request settled.
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { approvalDetail, approvalTitle } from '../../approval'
import type { ApprovalData } from '../../conversation'

const props = defineProps<{
  approval: ApprovalData
  /** Sends the user's decision; rejects when it could not be sent. */
  decide: (allow: boolean) => Promise<void>
}>()

// Set while the decision is sent, so a second click sends nothing.
const sending = ref(false)
const error = ref<string>()
const detail = computed(() => approvalDetail(props.approval.toolName, props.approval.input))

async function decide(allow: boolean): Promise<void> {
  if (sending.value) return
  sending.value = true
  error.value = undefined
  try {
    await props.decide(allow)
  } catch (cause) {
    error.value = errorMessage(cause)
    sending.value = false
  }
}
</script>

<template>
  <UAlert
    color="warning"
    variant="subtle"
    icon="i-lucide-shield-question"
    :title="approvalTitle(approval)"
    data-test="ai-chat-approval"
  >
    <template #description>
      <pre
        class="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-elevated p-2 font-mono text-xs text-default"
        data-test="ai-chat-approval-detail"
      >{{ detail }}</pre>
      <div class="mt-3 flex items-center gap-2">
        <UButton
          label="Allow"
          icon="i-lucide-check"
          size="sm"
          :disabled="sending"
          data-test="ai-chat-approval-allow"
          @click="decide(true)"
        />
        <UButton
          label="Deny"
          icon="i-lucide-x"
          size="sm"
          color="neutral"
          variant="outline"
          :disabled="sending"
          data-test="ai-chat-approval-deny"
          @click="decide(false)"
        />
        <span
          v-if="error"
          class="text-xs text-error"
        >{{ error }}</span>
      </div>
    </template>
  </UAlert>
</template>
