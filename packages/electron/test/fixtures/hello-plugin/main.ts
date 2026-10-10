// Stand-in for a plugin's main-process module, built through a generated-style manifest.
// The tests build it through the generated manifest to prove it is bundled.
import { defineDesktopMain } from '@nuxtbuilder/kit/main'

export default defineDesktopMain(({ handle }) => {
  handle('plugin:fixture:ping', () => 'FIXTURE_PLUGIN_PONG')
})
