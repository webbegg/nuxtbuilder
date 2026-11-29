import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildNuxt, loadNuxt } from 'nuxt/kit'
import type { Nuxt, NuxtPage } from '@nuxt/schema'
import { defineDesktopPlugin, type DesktopAppConfig, type DesktopMainContribution } from '@nuxtbuilder/kit'

// End to end through a real Nuxt instance: fake plugin modules push contributions
// through the hook, and the generated files are read back from `.nuxt/desktop/`.
const collector = fileURLToPath(new URL('./index.ts', import.meta.url))
// The fixture lives under the package's node_modules (git-ignored) so Nuxt can find itself from there.
const fixturesDir = fileURLToPath(new URL('../../node_modules/.cache/desktop-module-test', import.meta.url))

let rootDir: string
let nuxt: Nuxt | undefined

const plugin = (contribution: DesktopMainContribution) => (_options: unknown, hostNuxt: Nuxt) => {
  hostNuxt.hook('desktop:main-contributions', (list) => {
    list.push(contribution)
  })
}

const sourcesPlugin = (...dirs: string[]) => (_options: unknown, hostNuxt: Nuxt) => {
  hostNuxt.hook('desktop:tailwind-sources', (sources) => {
    sources.push(...dirs)
  })
}

const sectionsPlugin = (id: string, ...components: string[]) => (_options: unknown, hostNuxt: Nuxt) => {
  hostNuxt.hook('desktop:general-settings-sections', (sections) => {
    sections.push(...components.map(component => ({ id, component })))
  })
}

const panelPlugin = (id: string, label: string) => (_options: unknown, hostNuxt: Nuxt) => {
  hostNuxt.hook('desktop:assistant-panels', (panels) => {
    panels.push({ id, label, component: `/plugins/${id}/Panel.vue` })
  })
}

const settingsPagePlugin = (id: string, label: string) => (_options: unknown, hostNuxt: Nuxt) => {
  hostNuxt.hook('desktop:settings-pages', (pages) => {
    pages.push({ id, label, component: `/plugins/${id}/Settings.vue` })
  })
}

const navPlugin = (id: string, ...labels: string[]) => (_options: unknown, hostNuxt: Nuxt) => {
  hostNuxt.hook('desktop:nav-items', (items) => {
    items.push(...labels.map(label => ({ id, label, to: `/${id}` })))
  })
}

async function generate(...plugins: Array<ReturnType<typeof plugin>>): Promise<(name: string) => Promise<string>> {
  return generateWith({}, ...plugins)
}

async function generateWith(
  config: { desktop?: DesktopAppConfig, icon?: { clientBundle: { scan: { globInclude: string[] } } }, pages?: boolean } & Record<string, unknown>,
  ...plugins: Array<ReturnType<typeof plugin>>
): Promise<(name: string) => Promise<string>> {
  return loadAndBuild({ ...config, _prepare: true }, plugins)
}

async function loadAndBuild(
  config: Record<string, unknown>,
  plugins: ReadonlyArray<ReturnType<typeof plugin>>
): Promise<(name: string) => Promise<string>> {
  nuxt = await loadNuxt({
    cwd: rootDir,
    ready: true,
    // The collector is listed first on purpose: plugins registered after it must still be collected.
    overrides: { ssr: false, extends: [], telemetry: false, devtools: { enabled: false }, ...config, modules: [collector, ...plugins] }
  })
  // With `_prepare`, what `nuxt prepare` does: generate the app files without bundling.
  await buildNuxt(nuxt)
  return name => readFile(join(rootDir, '.nuxt', 'desktop', name), 'utf8')
}

/** Every file under `dir`, recursively, as one string. */
async function readTree(dir: string): Promise<string> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  const files = entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))
  return (await Promise.all(files.map(file => readFile(file, 'utf8')))).join('\n')
}

/** A plugin defined with the kit, so its options are resolved from the app's config. */
const optionsPlugin = (entry: string) => defineDesktopPlugin<{ clientId?: string, clientSecret?: string }>({
  meta: { id: 'calendar' },
  main: { entry, channels: ['plugin:calendar:sync'] }
}) as unknown as ReturnType<typeof plugin>

beforeEach(async () => {
  await mkdir(fixturesDir, { recursive: true })
  rootDir = await mkdtemp(join(fixturesDir, 'run-'))
  await writeFile(join(rootDir, 'main-notes.mjs'), 'export default function register() {}\n')
  await writeFile(join(rootDir, 'main-clock.mjs'), 'export default function register() {}\n')
})

afterEach(async () => {
  await nuxt?.close()
  nuxt = undefined
  await rm(rootDir, { recursive: true, force: true })
})

describe('desktop collector module', () => {
  it('generates empty files when no plugin contributes', async () => {
    const read = await generate()
    expect(await read('main-contributions.mjs')).toContain('export default []')
    expect(await read('channels.mjs')).toContain('Object.freeze([])')
    expect(await read('channels.d.ts')).toContain('export type DesktopChannel = never')
    expect(await read('sources.css')).not.toContain('@source')
    expect(await read('settings-sections.mjs')).toContain('export default []')
    expect(await read('nav-items.mjs')).toContain('Object.freeze([])')
    expect(await read('assistant-panel.mjs')).toContain('export default null')
    expect(await read('shell.mjs')).toContain('{"assistantPanel":null,"pages":[],"settingsSections":["general","appearance","integrations","notifications"],"plugins":[]}')
    expect(await read('settings-pages.mjs')).toContain('export default []')
  }, 60_000)

  it('writes the assistant panel a plugin adds', async () => {
    const read = await generate(panelPlugin('ai-chat', 'Claude'))
    expect(await read('assistant-panel.mjs')).toContain('import("/plugins/ai-chat/Panel.vue")')
    expect(await read('assistant-panel.d.ts')).toContain('declare const panel: PluginAssistantPanel | null')
    expect(await read('shell.mjs')).toContain('{"assistantPanel":"ai-chat"')
  }, 60_000)

  it('refuses a second assistant panel', async () => {
    await expect(generate(panelPlugin('ai-chat', 'Claude'), panelPlugin('helper', 'Helper'))).rejects.toThrow(
      /one assistant panel/
    )
  }, 60_000)

  it('gives the Electron host the app\'s pages and Settings sections, for the assistant', async () => {
    const read = await generate(navPlugin('calendar', 'Agenda'), settingsPagePlugin('calendar', 'Calendar'))
    expect(await read('shell.mjs')).toContain(
      '"pages":[{"label":"Agenda","path":"/calendar"}],"settingsSections":["general","appearance","integrations","notifications","calendar"]'
    )
  }, 60_000)

  it('lists the plugins\' own Settings pages, in plugin order', async () => {
    const read = await generate(settingsPagePlugin('calendar', 'Calendar'), settingsPagePlugin('notes', 'Notes'))
    const pages = await read('settings-pages.mjs')
    expect(pages.indexOf('import("/plugins/calendar/Settings.vue")')).toBeGreaterThan(0)
    expect(pages.indexOf('label: "Notes"')).toBeGreaterThan(pages.indexOf('label: "Calendar"'))
    expect(await read('settings-pages.d.ts')).toContain('declare const pages: readonly PluginSettingsPage[]')
  }, 60_000)

  it('refuses a Settings page named like a built-in section', async () => {
    await expect(generate(settingsPagePlugin('appearance', 'Looks'))).rejects.toThrow(/built-in section "appearance"/)
  }, 60_000)

  it('lists the nav items plugins add, in plugin order', async () => {
    const read = await generate(navPlugin('calendar', 'Agenda'), navPlugin('notes', 'Notes'))
    const items = await read('nav-items.mjs')
    expect(items.indexOf('"label":"Agenda"')).toBeGreaterThan(0)
    expect(items.indexOf('"label":"Notes"')).toBeGreaterThan(items.indexOf('"label":"Agenda"'))
    expect(await read('nav-items.d.ts')).toContain('declare const items: readonly PluginNavItem[]')
  }, 60_000)

  it('lists the Settings sections plugins contribute, in plugin order', async () => {
    const read = await generate(
      sectionsPlugin('calendar', '/plugins/calendar/Account.vue'),
      sectionsPlugin('notes', '/plugins/notes/Sync.vue')
    )
    const sections = await read('settings-sections.mjs')
    expect(sections.indexOf('import("/plugins/calendar/Account.vue")')).toBeGreaterThan(0)
    expect(sections.indexOf('import("/plugins/notes/Sync.vue")')).toBeGreaterThan(
      sections.indexOf('import("/plugins/calendar/Account.vue")')
    )
    expect(await read('settings-sections.d.ts')).toContain(
      'declare const sections: readonly PluginSettingsSection[]'
    )
  }, 60_000)

  it('writes one @source per plugin directory to sources.css, deduped and sorted', async () => {
    const read = await generate(
      sourcesPlugin('/plugins/notes', '/plugins/clock'),
      sourcesPlugin('/plugins/notes')
    )
    const css = await read('sources.css')
    expect(css).toContain('@source "/plugins/clock";\n@source "/plugins/notes";\n')
    expect(css.match(/@source/g)).toHaveLength(2)
  }, 60_000)

  it('adds the icons used in plugin directories to the @nuxt/icon client bundle', async () => {
    const pluginDir = join(rootDir, 'plugin-calendar')
    await mkdir(join(pluginDir, 'pages'), { recursive: true })
    await writeFile(join(pluginDir, 'pages', 'alert.vue'), '<template><UIcon name="i-lucide-video" /></template>\n')
    await writeFile(join(pluginDir, 'icons.ts'), 'export const icon = \'i-lucide-calendar-clock\'\n')
    // The app's scan options apply: core adds `ts` to the default globs.
    await generateWith({ icon: { clientBundle: { scan: { globInclude: ['**/*.{vue,ts}'] } } } }, sourcesPlugin(pluginDir))
    const icons = new Set(['lucide:house'])
    await nuxt!.callHook('icon:clientBundleIcons', icons)
    expect([...icons].sort()).toEqual(['lucide:calendar-clock', 'lucide:house', 'lucide:video'])
  }, 60_000)

  it('collects contributions from plugins registered after the collector', async () => {
    const notes = { id: 'notes', entry: join(rootDir, 'main-notes.mjs'), channels: ['plugin:notes:save'] }
    const clock = { id: 'clock', entry: join(rootDir, 'main-clock.mjs'), channels: ['plugin:clock:now'] }
    const read = await generate(plugin(notes), plugin(clock))

    const manifest = await read('main-contributions.mjs')
    expect(manifest).toContain(`import(${JSON.stringify(notes.entry)})`)
    expect(manifest).toContain(`import(${JSON.stringify(clock.entry)})`)
    expect(await read('channels.mjs')).toContain('["plugin:notes:save","plugin:clock:now"]')
    expect(await read('channels.d.ts')).toContain(
      'export type DesktopChannel = "plugin:notes:save" | "plugin:clock:now"'
    )
  }, 60_000)

  it('writes an empty app-config.mjs when the app declares no desktop section', async () => {
    const read = await generate()
    expect(await read('app-config.mjs')).toContain('export default Object.freeze({})')
  }, 60_000)

  it('writes the app\'s desktop section to app-config.mjs', async () => {
    const desktop: DesktopAppConfig = {
      backgroundMode: true,
      tray: { icon: 'build/trayTemplate.png', tooltip: 'Example App' },
      openAtLogin: { default: true }
    }
    const read = await generateWith({ desktop })
    expect(await read('app-config.mjs')).toContain(
      `export default Object.freeze(${JSON.stringify(desktop)})`
    )
  }, 60_000)

  describe('the app\'s own main code (desktop.main, ADR 0013)', () => {
    it('adds it as the contribution "app", with its channels, and keeps it out of app-config.mjs', async () => {
      const notes = { id: 'notes', entry: join(rootDir, 'main-notes.mjs'), channels: ['plugin:notes:save'] }
      const read = await generateWith(
        { desktop: { backgroundMode: true, main: { entry: './main-clock.mjs', channels: ['plugin:app:ping'] } } },
        plugin(notes)
      )
      const manifest = await read('main-contributions.mjs')
      expect(manifest).toContain(
        `{ id: "app", channels: ["plugin:app:ping"], load: () => import(${JSON.stringify(join(rootDir, 'main-clock.mjs'))}) }`
      )
      expect(manifest).toContain(`import(${JSON.stringify(notes.entry)})`)
      expect(await read('channels.mjs')).toContain('"plugin:app:ping"')
      expect(await read('app-config.mjs')).toContain('export default Object.freeze({"backgroundMode":true})')
    }, 60_000)

    it('lists a contribution pushed on the raw hook as a plugin too, so its pages are never the app\'s', async () => {
      const clock = { id: 'clock', entry: join(rootDir, 'main-clock.mjs'), channels: ['plugin:clock:now'] }
      const read = await generateWith({}, plugin(clock))
      expect(await read('shell.mjs')).toContain('"plugins":["clock"]')
    }, 60_000)

    it('lists every plugin\'s id in shell.mjs, main code or not', async () => {
      const read = await generateWith({}, optionsPlugin(join(rootDir, 'main-notes.mjs')), defineDesktopPlugin({ meta: { id: 'notes' } }) as unknown as ReturnType<typeof plugin>)
      expect(await read('shell.mjs')).toContain('"plugins":["calendar","notes"]')
    }, 60_000)

    it('needs no channels', async () => {
      const read = await generateWith({ desktop: { main: { entry: './main-clock.mjs' } } })
      expect(await read('main-contributions.mjs')).toContain('{ id: "app", channels: [], load: ')
    }, 60_000)

    it('refuses an entry that does not exist', async () => {
      await expect(generateWith({ desktop: { main: { entry: './desktop/main.ts' } } })).rejects.toThrow(
        /desktop\.main\.entry "\.\/desktop\/main\.ts" is not a file/
      )
    }, 60_000)

    it('refuses a channel outside plugin:app:, naming desktop.main.channels', async () => {
      await expect(
        generateWith({ desktop: { main: { entry: './main-clock.mjs', channels: ['plugin:notes:save'] } } })
      ).rejects.toThrow(/desktop\.main\.channels: .*channel "plugin:notes:save" must start with "plugin:app:"/)
    }, 60_000)

    it('refuses a plugin named "app", with or without desktop.main: the id is the app\'s', async () => {
      const app = plugin({ id: 'app', entry: join(rootDir, 'main-notes.mjs'), channels: [] })
      await expect(generateWith({ desktop: { main: { entry: './main-clock.mjs' } } }, app)).rejects.toThrow(
        /plugin "app".*desktop\.main/
      )
    }, 60_000)

    it('refuses a plugin named "app" when the app has no main code too', async () => {
      const app = plugin({ id: 'app', entry: join(rootDir, 'main-notes.mjs'), channels: [] })
      await expect(generate(app)).rejects.toThrow(/plugin "app".*desktop\.main/)
    }, 60_000)
  })

  it('lists the app\'s tray icon and its @Nx variants in packaged-files.json', async () => {
    const read = await generateWith({ desktop: { tray: { icon: './build/trayTemplate.png' } } })
    expect(JSON.parse(await read('packaged-files.json'))).toEqual([
      'build/trayTemplate.png',
      'build/trayTemplate@*x.png'
    ])
  }, 60_000)

  it('refuses an update repository that is not owner/name, when the app builds', async () => {
    await expect(generateWith({ desktop: { updates: { github: 'https://github.com/acme/notes' } } })).rejects.toThrow(
      /desktop\.updates\.github must be a GitHub repository/
    )
  }, 60_000)

  it('refuses a tray left click mode it does not know, when the app builds', async () => {
    await expect(generateWith({ desktop: { tray: { leftClick: 'window' as 'menu' } } })).rejects.toThrow(
      /desktop\.tray\.leftClick must be "menu", "toggle-window" or "popover"/
    )
  }, 60_000)

  it('refuses a tray popover route that is not a page of the app, when the app builds', async () => {
    await expect(
      generateWith({ desktop: { tray: { leftClick: 'popover', popover: { route: 'https://evil.example/' } } } })
    ).rejects.toThrow(/desktop\.tray\.popover\.route must be a page of the app/)
  }, 60_000)

  it('refuses a deep-link scheme the app may not own, when the app builds', async () => {
    await expect(generateWith({ desktop: { protocol: 'https' } })).rejects.toThrow(
      /desktop\.protocol "https" belongs to the system or the web/
    )
  }, 60_000)

  it('writes an empty packaged-files.json when the app sets no tray icon', async () => {
    const read = await generateWith({ desktop: { tray: { tooltip: 'Notes' } } })
    expect(JSON.parse(await read('packaged-files.json'))).toEqual([])
  }, 60_000)

  it('writes the options the app sets for a plugin into its main contribution', async () => {
    const read = await generateWith(
      { calendar: { clientId: 'app-client-id', clientSecret: 'app-client-secret' } },
      optionsPlugin(join(rootDir, 'main-notes.mjs'))
    )
    expect(await read('main-contributions.mjs')).toContain(
      'options: {"clientId":"app-client-id","clientSecret":"app-client-secret"}'
    )
  }, 60_000)

  it('fails Nuxt startup when a plugin option cannot be serialized, naming the plugin and the option', async () => {
    await expect(
      generateWith({ calendar: { clientId: () => 'id' } }, optionsPlugin(join(rootDir, 'main-notes.mjs')))
    ).rejects.toThrow(/Plugin "calendar": option "clientId" cannot be serialized to JSON \(a function\)/)
  }, 60_000)

  it('also writes the files the Electron build reads to <root>/.nuxt/desktop when Nuxt builds elsewhere', async () => {
    // `nuxt build` moves the build directory to node_modules/.cache/nuxt/.nuxt once `.nuxt` exists,
    // while the Electron build always reads `<root>/.nuxt/desktop`.
    const buildDir = join(rootDir, 'node_modules', '.cache', 'nuxt', '.nuxt')
    await generateWith(
      {
        buildDir,
        calendar: { clientId: 'from-this-build' },
        desktop: { backgroundMode: true, tray: { icon: './build/trayTemplate.png' } }
      },
      optionsPlugin(join(rootDir, 'main-notes.mjs'))
    )
    const electronDir = join(rootDir, '.nuxt', 'desktop')

    expect(await readFile(join(electronDir, 'main-contributions.mjs'), 'utf8')).toBe(
      await readFile(join(buildDir, 'desktop', 'main-contributions.mjs'), 'utf8')
    )
    expect(await readFile(join(electronDir, 'main-contributions.mjs'), 'utf8')).toContain('from-this-build')
    expect(await readFile(join(electronDir, 'channels.mjs'), 'utf8')).toContain('plugin:calendar:sync')
    expect(await readFile(join(electronDir, 'app-config.mjs'), 'utf8')).toContain('"backgroundMode":true')
    expect(JSON.parse(await readFile(join(electronDir, 'packaged-files.json'), 'utf8'))).toContain('build/trayTemplate.png')
    expect(await readFile(join(electronDir, 'shell.mjs'), 'utf8')).toContain('"assistantPanel":null')
  }, 60_000)

  it('keeps the plugin options out of the renderer bundle', async () => {
    await mkdir(join(rootDir, 'app'), { recursive: true })
    await writeFile(join(rootDir, 'app', 'app.vue'), '<template><p>RENDERER_PAGE_MARKER</p></template>\n')
    const read = await loadAndBuild(
      { calendar: { clientSecret: 'OPTION_SECRET_SENTINEL' } },
      [optionsPlugin(join(rootDir, 'main-notes.mjs'))]
    )

    expect(await read('main-contributions.mjs')).toContain('OPTION_SECRET_SENTINEL')
    const output = await readTree(join(rootDir, '.output'))
    // The page's own text is there, so this is the bundle the renderer loads.
    expect(output).toContain('RENDERER_PAGE_MARKER')
    expect(output).not.toContain('OPTION_SECRET_SENTINEL')
  }, 240_000)

  it('adds the pages a plugin declares under its prefix, its alert pages without the app shell', async () => {
    const pagesDir = join(rootDir, 'plugin-notes')
    await mkdir(pagesDir, { recursive: true })
    await writeFile(join(pagesDir, 'list.vue'), '<template><p>List</p></template>\n')
    await writeFile(join(pagesDir, 'alert.vue'), '<template><p>Alert</p></template>\n')
    const notes = defineDesktopPlugin({
      meta: { id: 'notes' },
      setup(_options, _nuxt, ctx) {
        ctx.addPage('list', join(pagesDir, 'list.vue'))
        ctx.addAlertPage('alert', join(pagesDir, 'alert.vue'))
      }
    })
    let resolved: NuxtPage[] = []
    const capture = (_options: unknown, hostNuxt: Nuxt) => {
      hostNuxt.hook('pages:resolved', (pages) => {
        resolved = pages
      })
    }
    await generateWith({ pages: true }, notes as ReturnType<typeof plugin>, capture)
    const byPath = Object.fromEntries(resolved.map(page => [page.path, page]))
    expect(byPath['/notes/list']).toMatchObject({ name: 'notes-list', file: join(pagesDir, 'list.vue') })
    expect(byPath['/notes/list']?.meta?.shell).toBeUndefined()
    expect(byPath['/notes/alert']).toMatchObject({ name: 'notes-alert', file: join(pagesDir, 'alert.vue'), meta: { shell: false } })
  }, 60_000)

  it('fails Nuxt startup when a plugin declares a page outside its prefix', async () => {
    const notes = defineDesktopPlugin({
      meta: { id: 'notes' },
      setup(_options, _nuxt, ctx) {
        ctx.addAlertPage('/mail/alert', join(rootDir, 'alert.vue'))
      }
    })
    await expect(generateWith({ pages: true }, notes as ReturnType<typeof plugin>)).rejects.toThrow(
      'Plugin "notes": page path "/mail/alert" must live under "/notes/".'
    )
  }, 60_000)

  it('fails Nuxt startup (not just the template) when two plugins declare the same channel', async () => {
    const a = { id: 'a', entry: join(rootDir, 'main-notes.mjs'), channels: ['plugin:a:x'] }
    const b = { id: 'b', entry: join(rootDir, 'main-clock.mjs'), channels: ['plugin:a:x'] }
    await expect(generate(plugin(a), plugin(b))).rejects.toThrow(
      /Channel "plugin:a:x" is declared by both "a" and "b"/
    )
  }, 60_000)
})
