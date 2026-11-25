import { UI_DEFAULTS } from './utils/ui-defaults'

export default defineAppConfig({
  ui: {
    colors: {
      primary: 'green',
      neutral: 'slate'
    },
    ...UI_DEFAULTS
  },
  shell: {
    // `true` turns on the sidebar shell: a resizable, collapsible sidebar with Home, the
    // plugins' nav items (`ctx.addNavItem`) and Settings. Off: each page's navbar holds them.
    sidebar: false
  }
})
