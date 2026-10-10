import { addTemplate, defineNuxtModule } from 'nuxt/kit'
import type { DesktopMainContribution } from '@nuxtbuilder/kit'
import { assertValidContributions } from './contributions'
import { renderChannels, renderChannelTypes, renderMainContributions } from './render'

// The framework's collector. Plugins push their main-process contribution through
// the `desktop:main-contributions` hook (declared by `@nuxtbuilder/kit`); this
// module renders the files the Electron build imports into `.nuxt/desktop/`.
export default defineNuxtModule({
  meta: { name: '@nuxtbuilder/core/desktop' },
  setup(_options, nuxt) {
    // Collected lazily (after every module has been installed and registered its
    // hook), so module order does not matter. Memoized so `modules:done` and the
    // three templates share one collection and one validation.
    let collected: Promise<DesktopMainContribution[]> | undefined
    const collect = () => collected ??= (async () => {
      const list: DesktopMainContribution[] = []
      await nuxt.callHook('desktop:main-contributions', list)
      assertValidContributions(list)
      return list
    })()

    // Nuxt only logs an error thrown by a template's `getContents` and carries on
    // without the file. Collecting here, once every module has registered its hook,
    // makes an invalid contribution (for example a duplicate channel) fail the build.
    nuxt.hook('modules:done', async () => {
      await collect()
    })

    // Imports main-process code: bundled by the Electron main build.
    addTemplate({
      filename: 'desktop/main-contributions.mjs',
      write: true,
      getContents: async () => renderMainContributions(await collect())
    })

    // Data only: safe for the sandboxed preload.
    addTemplate({
      filename: 'desktop/channels.mjs',
      write: true,
      getContents: async () => renderChannels(await collect())
    })

    addTemplate({
      filename: 'desktop/channels.d.ts',
      write: true,
      getContents: async () => renderChannelTypes(await collect())
    })
  }
})
