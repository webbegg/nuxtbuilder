import { copyFile, mkdir } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { addTemplate, defineNuxtModule } from 'nuxt/kit'
import { IconUsageScanner } from '@nuxt/icon/utils'
import type {
  DesktopAppConfig,
  DesktopAssistantPanel,
  DesktopMainContribution,
  DesktopNavItem,
  DesktopSettingsPage,
  DesktopSettingsSection
} from '@nuxtbuilder/kit'
import { APP_MAIN_ID, resolveAppMain } from '@nuxtbuilder/kit'
import { checkProtocolScheme, checkTrayConfig, checkUpdatesConfig } from '@nuxtbuilder/kit/shared'
import {
  assertSingleAssistantPanel,
  assertUniqueNavItems,
  assertValidContributions,
  assertValidSettingsPages
} from './contributions'
import {
  renderAssistantPanel,
  renderAssistantPanelTypes,
  renderAppConfig,
  renderChannels,
  renderChannelTypes,
  renderNavItems,
  renderNavItemTypes,
  renderSettingsPages,
  renderSettingsPageTypes,
  renderShell,
  renderSettingsSections,
  renderSettingsSectionTypes,
  renderMainContributions,
  renderPackagedFiles,
  renderTailwindSources
} from './render'
import { SETTINGS_SECTIONS } from '../../app/utils/settings-sections'

// The framework's collector. Plugins push their main-process contribution through
// the `desktop:main-contributions` hook (declared by `@nuxtbuilder/kit`); this
// module renders the files the Electron build imports into `.nuxt/desktop/`. It
// also collects the plugin directories Tailwind must scan (`desktop:tailwind-sources`)
// the sections plugins add to Settings (`desktop:general-settings-sections`), their own
// Settings pages (`desktop:settings-pages`) and their nav items (`desktop:nav-items`), and hands the app's own `desktop` config section to the Electron host.
/**
 * The generated files the Electron side reads: the main and preload builds import the `.mjs`
 * files (`@nuxtbuilder/electron/vite`), and packaging reads `packaged-files.json`.
 */
const ELECTRON_FILES = new Set([
  'desktop/main-contributions.mjs',
  'desktop/channels.mjs',
  'desktop/app-config.mjs',
  'desktop/shell.mjs',
  'desktop/packaged-files.json'
])

export default defineNuxtModule<DesktopAppConfig>({
  meta: { name: '@nuxtbuilder/core/desktop', configKey: 'desktop' },
  setup(options, nuxt) {
    // A wrong scheme, repository or tray fails the build, not the packaged app's deep links,
    // update checks or tray clicks.
    if (options.protocol !== undefined) checkProtocolScheme(options.protocol)
    if (options.updates !== undefined) checkUpdatesConfig(options.updates)
    if (options.tray !== undefined) checkTrayConfig(options.tray)
    // The app's own main code (ADR 0013): one more contribution, after the plugins'.
    const { main, ...hostConfig } = options
    const appMain = main === undefined ? undefined : resolveAppMain(nuxt.options.rootDir, main)

    // Collected lazily (after every module has been installed and registered its
    // hook), so module order does not matter. Memoized so `modules:done` and the
    // three templates share one collection and one validation.
    let collected: Promise<DesktopMainContribution[]> | undefined
    const collect = () => collected ??= (async () => {
      const list: DesktopMainContribution[] = []
      await nuxt.callHook('desktop:main-contributions', list)
      // The id is the app's, whether or not it sets `desktop.main` yet.
      const plugin = list.find(item => item.id === APP_MAIN_ID)
      if (plugin) {
        throw new Error(
          `The plugin "${APP_MAIN_ID}" (${plugin.entry}) takes the id of the app's own main code (desktop.main). Rename the plugin.`
        )
      }
      if (appMain) list.push(appMain)
      assertValidContributions(list)
      return list
    })()

    // Same lazy, memoized collection for the directories Tailwind must scan.
    let collectedSources: Promise<string[]> | undefined
    const collectSources = () => collectedSources ??= (async () => {
      const dirs: string[] = []
      await nuxt.callHook('desktop:tailwind-sources', dirs)
      return dirs
    })()

    // Same lazy, memoized collection for the sections plugins add to Settings.
    let collectedSections: Promise<DesktopSettingsSection[]> | undefined
    const collectSections = () => collectedSections ??= (async () => {
      const sections: DesktopSettingsSection[] = []
      await nuxt.callHook('desktop:general-settings-sections', sections)
      return sections
    })()

    // Same lazy, memoized collection for the app's assistant panel (one at most).
    let collectedPanel: Promise<DesktopAssistantPanel | undefined> | undefined
    const collectPanel = () => collectedPanel ??= (async () => {
      const panels: DesktopAssistantPanel[] = []
      await nuxt.callHook('desktop:assistant-panels', panels)
      assertSingleAssistantPanel(panels)
      return panels[0]
    })()

    // Same lazy, memoized collection for the plugins' own Settings pages.
    let collectedPages: Promise<DesktopSettingsPage[]> | undefined
    const collectPages = () => collectedPages ??= (async () => {
      const pages: DesktopSettingsPage[] = []
      await nuxt.callHook('desktop:settings-pages', pages)
      assertValidSettingsPages(pages)
      return pages
    })()

    // Same lazy, memoized collection for every plugin's id. A contribution pushed on the raw
    // hook counts too, so its pages are never taken for the app's (ADR 0013).
    let collectedPlugins: Promise<string[]> | undefined
    const collectPlugins = () => collectedPlugins ??= (async () => {
      const ids: string[] = []
      await nuxt.callHook('desktop:plugins', ids)
      const contributed = (await collect()).map(item => item.id).filter(id => id !== APP_MAIN_ID)
      return [...new Set([...ids, ...contributed])]
    })()

    // Same lazy, memoized collection for the nav items plugins add.
    let collectedNavItems: Promise<DesktopNavItem[]> | undefined
    const collectNavItems = () => collectedNavItems ??= (async () => {
      const items: DesktopNavItem[] = []
      await nuxt.callHook('desktop:nav-items', items)
      assertUniqueNavItems(items)
      return items
    })()

    // @nuxt/icon scans the layers only, and plugins are modules, so the icons their pages use
    // would be missing from the client bundle (the packaged app fetches no icon at runtime).
    // Scan the plugin directories too, with the app's own scan options.
    nuxt.hook('icon:clientBundleIcons', async (icons) => {
      const dirs = await collectSources()
      if (!dirs.length) return
      const scan = (nuxt.options as { icon?: { clientBundle?: { scan?: ConstructorParameters<typeof IconUsageScanner>[0] } } })
        .icon?.clientBundle?.scan
      await new IconUsageScanner(scan && scan !== true ? scan : {}).scanFiles(dirs, icons)
    })

    // Nuxt only logs an error thrown by a template's `getContents` and carries on
    // without the file. Collecting here, once every module has registered its hook,
    // makes an invalid contribution (for example a duplicate channel) fail the build.
    nuxt.hook('modules:done', async () => {
      await collect()
      await collectNavItems()
      await collectPanel()
      await collectPages()
    })

    // The Electron build always reads these from `<rootDir>/.nuxt/desktop`, but `nuxt build` moves
    // the build directory to `node_modules/.cache/nuxt/.nuxt` once `.nuxt` exists (after
    // `nuxt prepare`). Copy them there too, so the Electron build gets this build's plugin
    // contributions, options, app config and packaged files rather than those of the last prepare.
    const electronDir = resolve(nuxt.options.rootDir, '.nuxt', 'desktop')
    if (resolve(nuxt.options.buildDir, 'desktop') !== electronDir) {
      nuxt.hook('app:templatesGenerated', async (_app, templates) => {
        const read = templates.filter(template => ELECTRON_FILES.has(template.filename))
        if (!read.length) return
        await mkdir(electronDir, { recursive: true })
        await Promise.all(read.map(template => copyFile(template.dst, join(electronDir, basename(template.filename)))))
      })
    }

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

    // The app's `desktop` section (`{}` when it declares none), for the Electron main build.
    addTemplate({
      filename: 'desktop/app-config.mjs',
      write: true,
      getContents: () => renderAppConfig(hostConfig)
    })

    // The files the app ships for the host to load at runtime (the tray icon), for the base
    // packaging config of `@nuxtbuilder/electron`.
    addTemplate({
      filename: 'desktop/packaged-files.json',
      write: true,
      getContents: () => renderPackagedFiles(options)
    })

    // Imported by the Settings modal's sections (`#build/desktop/settings-sections`).
    addTemplate({
      filename: 'desktop/settings-sections.mjs',
      write: true,
      getContents: async () => renderSettingsSections(await collectSections())
    })

    addTemplate({
      filename: 'desktop/settings-sections.d.ts',
      write: true,
      getContents: () => renderSettingsSectionTypes()
    })

    // For the Electron main and preload builds: the plugin whose pushes reach the main window
    // on every page, since its assistant panel is there, and the pages and Settings sections the
    // host gives that plugin (ADR 0009).
    addTemplate({
      filename: 'desktop/shell.mjs',
      write: true,
      getContents: async () => renderShell({
        assistantPanel: (await collectPanel())?.id ?? null,
        pages: (await collectNavItems()).map(item => ({ label: item.label, path: item.to })),
        settingsSections: [...SETTINGS_SECTIONS.map(section => section.id), ...(await collectPages()).map(page => page.id)],
        plugins: await collectPlugins()
      })
    })

    // Imported by the shell's assistant panel (`#build/desktop/assistant-panel`).
    addTemplate({
      filename: 'desktop/assistant-panel.mjs',
      write: true,
      getContents: async () => renderAssistantPanel(await collectPanel())
    })

    addTemplate({
      filename: 'desktop/assistant-panel.d.ts',
      write: true,
      getContents: () => renderAssistantPanelTypes()
    })

    // Imported by the Settings modal, the command palette and deep links
    // (`#build/desktop/settings-pages`).
    addTemplate({
      filename: 'desktop/settings-pages.mjs',
      write: true,
      getContents: async () => renderSettingsPages(await collectPages())
    })

    addTemplate({
      filename: 'desktop/settings-pages.d.ts',
      write: true,
      getContents: () => renderSettingsPageTypes()
    })

    // Imported by the sidebar and the command palette (`#build/desktop/nav-items`).
    addTemplate({
      filename: 'desktop/nav-items.mjs',
      write: true,
      getContents: async () => renderNavItems(await collectNavItems())
    })

    addTemplate({
      filename: 'desktop/nav-items.d.ts',
      write: true,
      getContents: () => renderNavItemTypes()
    })

    // Imported by core's `main.css` (`#build/desktop/sources.css`), like Nuxt UI's `ui.css`.
    addTemplate({
      filename: 'desktop/sources.css',
      write: true,
      getContents: async () => renderTailwindSources(await collectSources())
    })
  }
})
