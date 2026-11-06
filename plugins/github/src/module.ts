import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { GITHUB_CHANNELS } from './github'

// The user's GitHub pull requests: <GithubPullRequests> for an app page such as Indaface's Home,
// a Settings → Integrations card with the account, and a Settings → Notifications section for new
// pull requests in the watched repositories. They come from the GitHub CLI (`gh`), which keeps
// its own sign-in.
export default defineDesktopPlugin({
  meta: {
    id: 'github',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: Object.values(GITHUB_CHANNELS)
  },

  setup(_options, _nuxt, ctx) {
    // components/PullRequests.vue becomes <GithubPullRequests>.
    ctx.addComponentsDir('./runtime/components')
    ctx.addSettingsSection('integrations', './runtime/settings/IntegrationsSection.vue')
    ctx.addSettingsSection('notifications', './runtime/settings/NotificationsSection.vue')
  }
})
