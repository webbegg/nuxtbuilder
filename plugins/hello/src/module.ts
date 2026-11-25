import { addImportsDir } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'

// A NuxtBuilder plugin is a Nuxt module that owns a namespace derived from its id:
//   components  Hello*   pages  /hello/*   routes  /api/_hello/*   channels  plugin:hello:*
// Everything it contributes goes through `defineDesktopPlugin`, which enforces that.
export default defineDesktopPlugin({
  meta: {
    id: 'hello',
    // Lets `ctx.resolve` and the relative `main.entry` below find files next to this one.
    url: import.meta.url
  },

  // The Electron main-process half. `entry` is bundled into the app's main process;
  // `channels` is the allowlist: the preload only lets the renderer invoke these or listen
  // to their pushes, and the host rejects handlers and pushes on any other channel.
  main: {
    entry: './main.ts',
    channels: ['plugin:hello:greet', 'plugin:hello:greeted']
  },

  setup(_options, _nuxt, ctx) {
    // components/Greeting.vue becomes <HelloGreeting>.
    ctx.addComponentsDir('./runtime/components')

    // Must live under /api/_hello/. Nitro serves it in dev and inside the packaged app.
    ctx.addServerRoute(`${ctx.apiPrefix}greeting`, './runtime/server/greeting.get.ts', {
      method: 'get'
    })

    // Pages live under /hello: '' is /hello itself. `ctx.addAlertPage` adds a page for the
    // alert window, without the app shell.
    ctx.addPage('', './runtime/pages/hello.vue')
    // Its entry in the app's sidebar (when the app turns it on) and in the ⌘K palette.
    ctx.addNavItem({ label: 'Hello', icon: 'i-lucide-hand' })

    // The kit has no wrapper for composables: plain `nuxt/kit` calls are fine.
    addImportsDir(ctx.resolve('./runtime/composables'))

    // A section of its own in Settings → General, below the built-in settings.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})
