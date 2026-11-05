import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { JIRA_CHANNELS } from './jira'

// The open Jira tickets assigned to the user: <JiraTickets> for an app page such as Indaface's
// Home, and a Settings → General section for the Jira site, email and API token. Without a
// token, the tickets come from the Atlassian CLI (`acli`) when it is installed and signed in.
export default defineDesktopPlugin({
  meta: {
    id: 'jira',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: Object.values(JIRA_CHANNELS)
  },

  setup(_options, _nuxt, ctx) {
    // components/Tickets.vue becomes <JiraTickets>.
    ctx.addComponentsDir('./runtime/components')
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})
