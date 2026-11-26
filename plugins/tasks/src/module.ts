import { addImportsDir } from 'nuxt/kit'
import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { TASK_CHANNELS } from './tasks'

// The user's task list, which the user and the app's assistant both work on: the pages call the
// channels, and the assistant panel's plugin runs the same work through the actions the main
// module adds (kit ADR 0009). Pages live under /tasks, channels under plugin:tasks:*.
export default defineDesktopPlugin({
  meta: {
    id: 'tasks',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: Object.values(TASK_CHANNELS)
  },

  setup(_options, _nuxt, ctx) {
    ctx.addPage('', './runtime/pages/tasks.vue')
    ctx.addPage('done', './runtime/pages/done.vue')
    ctx.addNavItem({ label: 'Tasks', icon: 'i-lucide-list-todo' })
    ctx.addNavItem({ label: 'Done', icon: 'i-lucide-circle-check-big', to: '/tasks/done' })
    addImportsDir(ctx.resolve('./runtime/composables'))
  }
})
