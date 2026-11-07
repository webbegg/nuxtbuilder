import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { ASSISTANT_CHANNELS } from './triage'

// A day assistant: <AssistantBriefing>, a card for a page such as Indaface's Home, builds the
// briefing, the unread inbox and the day plan from the other plugins' channels and ai-chat's `ask`
// when the user asks for it; this main module only keeps what the user snoozed or discarded, on
// this machine.
export default defineDesktopPlugin({
  meta: {
    id: 'assistant',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: Object.values(ASSISTANT_CHANNELS)
  },

  setup(_options, _nuxt, ctx) {
    // components/Briefing.vue becomes <AssistantBriefing>, InboxRow.vue <AssistantInboxRow>.
    ctx.addComponentsDir('./runtime/components')
  }
})
