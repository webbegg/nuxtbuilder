import { defineDesktopPlugin } from '@nuxtbuilder/kit'
import { PLANNER_CHANNELS } from './planner'

// Plans Jira tickets and GitHub pull requests on the free time of the day: <PlannerDragSource>
// makes the task rows inside it draggable, and <PlannerOverlay> draws the free spots they drop on
// over an hour grid, such as the google-calendar agenda's on Indaface's Home.
export default defineDesktopPlugin({
  meta: {
    id: 'planner',
    url: import.meta.url
  },

  main: {
    entry: './main.ts',
    channels: Object.values(PLANNER_CHANNELS)
  },

  setup(_options, _nuxt, ctx) {
    // components/Overlay.vue becomes <PlannerOverlay>, DragSource.vue <PlannerDragSource>.
    ctx.addComponentsDir('./runtime/components')
  }
})
