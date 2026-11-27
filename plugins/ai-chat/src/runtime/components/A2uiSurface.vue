<script setup lang="ts">
// An A2UI surface Claude showed (`show-ui`, ADR 0012), drawn from `root` with our Nuxt UI catalog.
// The timeline checked it whole before it got here. Its data model lives here: the inputs write
// to it, and a button reads its action's context from it.
import { provide, reactive, ref } from 'vue'
import { copyJson, type DataModel, type Surface } from '../../a2ui'
import { A2UI_CONTEXT } from './a2ui-context'
import A2uiNode from './A2uiNode.vue'

const props = defineProps<{
  surface: Surface
  /** Sends a button's action as the user's message; unset while a turn runs or for an earlier reply. */
  reply?: (text: string) => Promise<void>
}>()

const model = ref<DataModel>(copyJson(props.surface.dataModel) as DataModel)

provide(A2UI_CONTEXT, {
  surface: props.surface,
  model,
  touched: reactive(new Set<string>()),
  send: () => props.reply
})
</script>

<template>
  <div
    class="flex flex-col gap-3 text-sm"
    data-test="ai-chat-surface"
  >
    <A2uiNode
      id="root"
      scope=""
      :depth="1"
    />
  </div>
</template>
