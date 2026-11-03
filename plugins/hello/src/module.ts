import { addImportsDir, extendPages } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'

// A NuxtBuilder plugin is a Nuxt module that owns a namespace derived from its id:
//   components  Hello*            routes  /api/_hello/*            channels  plugin:hello:*
// Everything it contributes goes through `defineDesktopPlugin`, which enforces that.
export default defineDesktopPlugin({
  meta: {
    id: 'hello',
    // Lets `ctx.resolve` and the relative `main.entry` below find files next to this one.
    url: import.meta.url
  },

  // The Electron main-process half. `entry` is bundled into the app's main process;
  // `channels` is the allowlist: the preload only lets the renderer invoke these, and the
  // host rejects handlers on any other channel.
  main: {
    entry: './main.ts',
    channels: ['plugin:hello:greet']
  },

  setup(_options, _nuxt, ctx) {
    // components/Greeting.vue becomes <HelloGreeting>.
    ctx.addComponentsDir('./runtime/components')

    // Must live under /api/_hello/. Nitro serves it in dev and inside the packaged app.
    ctx.addServerRoute(`${ctx.apiPrefix}greeting`, './runtime/server/greeting.get.ts', {
      method: 'get'
    })

    // The kit has no wrapper for pages and composables: plain `nuxt/kit` calls are fine.
    extendPages((pages) => {
      pages.push({ name: 'hello', path: '/hello', file: ctx.resolve('./runtime/pages/hello.vue') })
    })
    addImportsDir(ctx.resolve('./runtime/composables'))

    // A section of its own in Settings → General, below the built-in settings.
    ctx.addGeneralSettingsSection('./runtime/settings/GeneralSection.vue')
  }
})
