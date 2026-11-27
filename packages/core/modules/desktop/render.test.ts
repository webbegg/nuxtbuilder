import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type {
  DesktopAssistantPanel,
  DesktopMainContribution,
  DesktopNavItem,
  DesktopSettingsPage,
  DesktopSettingsSection
} from '@nuxtbuilder/kit'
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
  renderSettingsSections,
  renderSettingsSectionTypes,
  renderShell,
  renderMainContributions,
  renderTailwindSources
} from './render'

const notes: DesktopMainContribution = {
  id: 'notes',
  entry: '/plugins/notes/main.ts',
  channels: ['plugin:notes:save', 'plugin:notes:list']
}
const clock: DesktopMainContribution = {
  id: 'clock',
  entry: 'C:\\plugins\\clock\\main.ts',
  channels: ['plugin:clock:now']
}

describe('renderMainContributions', () => {
  it('exports an empty array when there are no plugins', () => {
    const source = renderMainContributions([])
    expect(source).toContain('export default []')
    expect(source).not.toContain('import ')
  })

  it('emits a lazy loader per entry with its id and channels, and no static import', () => {
    const source = renderMainContributions([notes, clock])
    expect(source).toContain(
      '{ id: "notes", channels: ["plugin:notes:save","plugin:notes:list"], load: () => import("/plugins/notes/main.ts") }'
    )
    // Drive-letter paths are emitted with forward slashes, which Vite resolves on Windows.
    expect(source).toContain(
      '{ id: "clock", channels: ["plugin:clock:now"], load: () => import("C:/plugins/clock/main.ts") }'
    )
    // A static import would evaluate plugin code while the main bundle loads, outside the
    // per-plugin error handling.
    expect(source).not.toMatch(/^import /m)
  })

  it('normalizes Windows drive and UNC paths to forward slashes', () => {
    const source = renderMainContributions([
      { id: 'a', entry: 'D:\\apps\\a\\main.ts', channels: [] },
      { id: 'b', entry: '\\\\server\\share\\b\\main.ts', channels: [] }
    ])
    expect(source).toContain('load: () => import("D:/apps/a/main.ts")')
    expect(source).toContain('load: () => import("//server/share/b/main.ts")')
    expect(source).not.toContain('\\\\')
  })

  it('leaves a POSIX path alone, even if it contains a backslash', () => {
    const source = renderMainContributions([
      { id: 'a', entry: '/plugins/we\\ird/main.ts', channels: [] }
    ])
    expect(source).toContain('import("/plugins/we\\\\ird/main.ts")')
  })

  it('marks the file as generated', () => {
    expect(renderMainContributions([])).toMatch(/^\/\/ GENERATED/)
  })

  async function manifestFor(files: Record<string, string>, entry: string) {
    const dir = await mkdtemp(join(tmpdir(), 'render-'))
    for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content)
    const contribution = { id: 'a', entry: join(dir, entry), channels: ['plugin:a:x'] }
    await writeFile(join(dir, 'manifest.mjs'), renderMainContributions([contribution]))
    return (await import(join(dir, 'manifest.mjs'))).default
  }

  it('produces a module that evaluates to the contribution list without loading any plugin', async () => {
    const manifest = await manifestFor(
      { 'main.mjs': 'throw new Error("evaluated too early")\n' },
      'main.mjs'
    )
    expect(manifest).toHaveLength(1)
    expect(manifest[0]).toMatchObject({ id: 'a', channels: ['plugin:a:x'] })
    expect(typeof manifest[0].load).toBe('function')
  })

  it('emits the plugin options as data, and the module evaluates to them', async () => {
    const options = { clientId: 'id "quoted"', nested: { list: [1, null, true] } }
    const source = renderMainContributions([{ ...notes, options }])
    expect(source).toContain(`options: ${JSON.stringify(options)}, load: () => import(`)

    const dir = await mkdtemp(join(tmpdir(), 'render-'))
    await writeFile(join(dir, 'main.mjs'), 'export default function register() {}\n')
    await writeFile(
      join(dir, 'manifest.mjs'),
      renderMainContributions([{ id: 'a', entry: join(dir, 'main.mjs'), channels: [], options }])
    )
    expect((await import(join(dir, 'manifest.mjs'))).default[0].options).toEqual(options)
  })

  it('loads the plugin module on demand', async () => {
    const manifest = await manifestFor(
      { 'main.mjs': 'export default function register() {}\n' },
      'main.mjs'
    )
    expect(typeof (await manifest[0].load()).default).toBe('function')
  })

  it('surfaces a top-level throw of the plugin module through load()', async () => {
    const manifest = await manifestFor({ 'main.mjs': 'throw new Error("boom at import")\n' }, 'main.mjs')
    await expect(manifest[0].load()).rejects.toThrow('boom at import')
  })
})

describe('renderChannels', () => {
  it('exports a frozen empty array when there are no plugins', () => {
    expect(renderChannels([])).toContain('export default Object.freeze([])')
  })

  it('lists every channel in contribution order', () => {
    const source = renderChannels([notes, clock])
    expect(source).toContain(
      'export default Object.freeze(["plugin:notes:save","plugin:notes:list","plugin:clock:now"])'
    )
  })
})

describe('renderChannelTypes', () => {
  it('uses never when there are no channels', () => {
    const source = renderChannelTypes([])
    expect(source).toContain('export type DesktopChannel = never')
    expect(source).toContain('export default channels')
  })

  it('unions every channel', () => {
    const source = renderChannelTypes([notes, clock])
    expect(source).toContain(
      'export type DesktopChannel = "plugin:notes:save" | "plugin:notes:list" | "plugin:clock:now"'
    )
    expect(source).toContain('declare const channels: readonly DesktopChannel[]')
  })
})

describe('renderTailwindSources', () => {
  it('emits a comment and no @source when there are no plugins', () => {
    const css = renderTailwindSources([])
    expect(css).toMatch(/^\/\* GENERATED/)
    expect(css).not.toContain('@source')
  })

  it('emits one @source line per directory', () => {
    const css = renderTailwindSources(['/plugins/notes', '/plugins/clock'])
    expect(css).toContain('@source "/plugins/clock";\n')
    expect(css).toContain('@source "/plugins/notes";\n')
  })

  it('sorts and dedupes, so module order does not change the output', () => {
    const forward = renderTailwindSources(['/plugins/b', '/plugins/a', '/plugins/b'])
    expect(forward.match(/@source/g)).toHaveLength(2)
    expect(forward.indexOf('/plugins/a')).toBeLessThan(forward.indexOf('/plugins/b'))
    expect(renderTailwindSources(['/plugins/a', '/plugins/b'])).toBe(forward)
  })

  it('normalizes Windows drive and UNC paths to forward slashes', () => {
    const css = renderTailwindSources(['D:\\apps\\a', '\\\\server\\share\\b'])
    expect(css).toContain('@source "D:/apps/a";')
    expect(css).toContain('@source "//server/share/b";')
    expect(css).not.toContain('\\')
  })

  it('escapes quotes and backslashes of a POSIX path inside the CSS string', () => {
    const css = renderTailwindSources(['/plugins/we"ird\\dir'])
    expect(css).toContain('@source "/plugins/we\\"ird\\\\dir";')
  })
})

describe('renderAppConfig', () => {
  async function evaluate(source: string) {
    const dir = await mkdtemp(join(tmpdir(), 'render-app-config-'))
    await writeFile(join(dir, 'app-config.mjs'), source)
    return (await import(join(dir, 'app-config.mjs'))).default
  }

  it('exports an empty config when the app declares no desktop section', async () => {
    expect(await evaluate(renderAppConfig({}))).toEqual({})
  })

  it('exports the declared desktop section, frozen', async () => {
    const config = await evaluate(renderAppConfig({
      backgroundMode: true,
      tray: { icon: 'build/tray "Template".png', tooltip: 'Example App' },
      openAtLogin: { default: true }
    }))
    expect(config).toEqual({
      backgroundMode: true,
      tray: { icon: 'build/tray "Template".png', tooltip: 'Example App' },
      openAtLogin: { default: true }
    })
    expect(Object.isFrozen(config)).toBe(true)
  })

  it('marks the file as generated and imports nothing', () => {
    const source = renderAppConfig({ backgroundMode: true })
    expect(source).toMatch(/^\/\/ GENERATED/)
    expect(source).not.toMatch(/^import /m)
  })
})

describe('renderSettingsSections', () => {
  const account: DesktopSettingsSection = { id: 'calendar', component: '/plugins/calendar/Account.vue' }
  const sync: DesktopSettingsSection = { id: 'notes', component: 'C:\\plugins\\notes\\Sync.vue' }

  it('exports an empty array when no plugin contributes a section', () => {
    const source = renderSettingsSections([])
    expect(source).toContain('export default []')
    expect(source).not.toContain('import')
  })

  it('emits a lazy loader per section, in contribution order, keyed by plugin id and position', () => {
    const source = renderSettingsSections([account, sync, { ...account, component: '/b.vue' }])
    expect(source).toContain(
      [
        'export default [',
        '  { id: "calendar", key: "calendar:0", section: "general", load: () => import("/plugins/calendar/Account.vue") },',
        '  { id: "notes", key: "notes:0", section: "general", load: () => import("C:/plugins/notes/Sync.vue") },',
        '  { id: "calendar", key: "calendar:1", section: "general", load: () => import("/b.vue") }',
        ']'
      ].join('\n')
    )
  })

  it('tags each section with the Settings section it goes to', () => {
    const source = renderSettingsSections([
      { ...account, section: 'integrations' },
      { ...sync, section: 'notifications' },
      { ...account, component: '/b.vue', section: 'general' }
    ])
    expect(source).toContain('{ id: "calendar", key: "calendar:0", section: "integrations", load:')
    expect(source).toContain('{ id: "notes", key: "notes:0", section: "notifications", load:')
    expect(source).toContain('{ id: "calendar", key: "calendar:1", section: "general", load:')
  })

  it('marks the file as generated', () => {
    expect(renderSettingsSections([])).toMatch(/^\/\/ GENERATED by @nuxtbuilder\/core/)
  })

  it('types the list as Vue component loaders of a Settings section', () => {
    const types = renderSettingsSectionTypes()
    expect(types).toContain('export interface PluginSettingsSection')
    expect(types).toContain('section: \'general\' | \'integrations\' | \'notifications\'')
    expect(types).toContain('load: () => Promise<{ default: Component }>')
    expect(types).toContain('declare const sections: readonly PluginSettingsSection[]')
    expect(types).toContain('export default sections')
  })
})

// Read by the Electron main and preload builds: data only, no import.
describe('renderShell', () => {
  it('names the plugin that fills the assistant panel, or null', () => {
    expect(renderShell({ assistantPanel: 'ai-chat' })).toContain('export default Object.freeze({"assistantPanel":"ai-chat",')
    expect(renderShell({ assistantPanel: null })).toContain('export default Object.freeze({"assistantPanel":null,')
    expect(renderShell({ assistantPanel: 'ai-chat' })).not.toContain('import')
  })

  it('lists the app\'s pages and Settings sections for the assistant, empty when none are given', () => {
    const source = renderShell({
      assistantPanel: 'ai-chat',
      pages: [{ label: 'Say "hi"', path: '/hello' }],
      settingsSections: ['general', 'ai-chat']
    })
    expect(source).toContain('"pages":[{"label":"Say \\"hi\\"","path":"/hello"}]')
    expect(source).toContain('"settingsSections":["general","ai-chat"]')
    expect(renderShell({ assistantPanel: null })).toContain('"pages":[],"settingsSections":[]')
  })

  it('lists every plugin\'s id, so the host knows which pages are the app\'s own', () => {
    expect(renderShell({ assistantPanel: null, plugins: ['tasks', 'ai-chat'] })).toContain('"plugins":["tasks","ai-chat"]')
    expect(renderShell({ assistantPanel: null })).toContain('"plugins":[]')
  })
})

describe('renderAssistantPanel', () => {
  const panel: DesktopAssistantPanel = { id: 'ai-chat', label: 'Say "hi"', icon: 'i-lucide-sparkles', component: 'C:\\plugins\\ai-chat\\Panel.vue' }

  it('exports null when no plugin adds a panel', () => {
    const source = renderAssistantPanel(undefined)
    expect(source).toContain('export default null')
    expect(source).not.toContain('import')
  })

  it('emits the panel with a lazy loader, escaped', () => {
    expect(renderAssistantPanel(panel)).toContain(
      'export default { id: "ai-chat", label: "Say \\"hi\\"", icon: "i-lucide-sparkles", load: () => import("C:/plugins/ai-chat/Panel.vue") }'
    )
    expect(renderAssistantPanel({ ...panel, icon: undefined })).not.toContain('icon:')
  })

  it('marks the file as generated and types it', () => {
    expect(renderAssistantPanel(undefined)).toMatch(/^\/\/ GENERATED by @nuxtbuilder\/core/)
    const types = renderAssistantPanelTypes()
    expect(types).toContain('export interface PluginAssistantPanel')
    expect(types).toContain('declare const panel: PluginAssistantPanel | null')
  })
})

describe('renderSettingsPages', () => {
  const notes: DesktopSettingsPage = { id: 'notes', label: 'Say "hi"', icon: 'i-lucide-notebook', component: 'C:\\plugins\\notes\\Settings.vue' }
  const clock: DesktopSettingsPage = { id: 'clock', label: 'Clock', component: '/plugins/clock/Settings.vue' }

  it('exports an empty list when no plugin adds a page', () => {
    const source = renderSettingsPages([])
    expect(source).toContain('export default []')
    expect(source).not.toContain('import')
  })

  it('emits each page with a lazy loader, in contribution order, escaped', () => {
    expect(renderSettingsPages([notes, clock])).toContain(
      [
        'export default [',
        '  { id: "notes", label: "Say \\"hi\\"", icon: "i-lucide-notebook", load: () => import("C:/plugins/notes/Settings.vue") },',
        '  { id: "clock", label: "Clock", load: () => import("/plugins/clock/Settings.vue") }',
        ']'
      ].join('\n')
    )
  })

  it('marks the file as generated and types it', () => {
    expect(renderSettingsPages([])).toMatch(/^\/\/ GENERATED by @nuxtbuilder\/core/)
    const types = renderSettingsPageTypes()
    expect(types).toContain('export interface PluginSettingsPage')
    expect(types).toContain('declare const pages: readonly PluginSettingsPage[]')
  })
})

describe('renderNavItems', () => {
  const notes: DesktopNavItem = { id: 'notes', label: 'Notes', icon: 'i-lucide-notebook', to: '/notes' }
  const archive: DesktopNavItem = { id: 'notes', label: 'Say "hi"', to: '/notes/archive' }

  it('exports an empty frozen list when no plugin adds an item', () => {
    expect(renderNavItems([])).toContain('export default Object.freeze([])')
  })

  it('emits the items as data, in contribution order, escaped', () => {
    expect(renderNavItems([notes, archive])).toContain(
      'export default Object.freeze([{"id":"notes","label":"Notes","icon":"i-lucide-notebook","to":"/notes"},{"id":"notes","label":"Say \\"hi\\"","to":"/notes/archive"}])'
    )
  })

  it('marks the file as generated and types it', () => {
    expect(renderNavItems([])).toMatch(/^\/\/ GENERATED by @nuxtbuilder\/core/)
    const types = renderNavItemTypes()
    expect(types).toContain('export interface PluginNavItem')
    expect(types).toContain('declare const items: readonly PluginNavItem[]')
    expect(types).toContain('export default items')
  })
})
