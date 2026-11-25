import { UI_DEFAULTS } from './utils/ui-defaults'

export default defineAppConfig({
  ui: {
    colors: {
      primary: 'green',
      neutral: 'slate'
    },
    ...UI_DEFAULTS
  }
})
