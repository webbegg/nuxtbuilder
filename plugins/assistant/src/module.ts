import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { ASSISTANT_CHANNELS } from './triage'

// A day assistant: the unread inbox of GitHub and Jira items, and what the user snoozed or
// discarded, kept on this machine by this main module.
export default defineDesktopPlugin({
  meta: {
    id: 'assistant',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: Object.values(ASSISTANT_CHANNELS)
  }
})
