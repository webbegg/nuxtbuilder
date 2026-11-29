// Nuxt-free shared types. Re-exported by both entry points, so this module must
// never import `nuxt`, `@nuxt/*` or `electron`.

/**
 * One plugin's contribution to the Electron main process, collected through the
 * `desktop:main-contributions` Nuxt hook.
 */
export interface DesktopMainContribution {
  /** Plugin id; also the IPC channel namespace (`plugin:<id>:*`). */
  id: string
  /** Absolute path to a module whose default export is a `DesktopMainRegister`. */
  entry: string
  /** IPC channels the renderer may invoke; validated against the plugin id. */
  channels: string[]
  /**
   * The plugin's resolved options (its defaults merged under the app's
   * `nuxt.config[configKey]`), handed to its main process as `ctx.options`. They must be
   * JSON-serializable, which the collector checks at build time, and they are written
   * into the main bundle only, never into the renderer. Absent means none.
   */
  options?: DesktopPluginOptionValues
}

/**
 * A plugin's options as its main process receives them: a JSON object. `undefined`
 * properties are dropped, as `JSON.stringify` does.
 */
export type DesktopPluginOptionValues = Readonly<Record<string, unknown>>

/** The `main` option of `defineDesktopPlugin`. */
export interface DesktopPluginMain {
  /**
   * Main-process module. An absolute path is used as is; a relative path is
   * resolved against `meta.url`.
   */
  entry: string
  /** Channels the module handles, each `plugin:<id>:<name>`. */
  channels: string[]
}

/** The sections of the Settings modal a plugin can add to. */
export const PLUGIN_SETTINGS_SECTIONS = ['general', 'integrations', 'notifications'] as const

export type PluginSettingsSectionId = (typeof PLUGIN_SETTINGS_SECTIONS)[number]

/**
 * A section a plugin contributes to the Settings modal, collected through the
 * `desktop:general-settings-sections` Nuxt hook. Sections render below the built-in
 * settings of their Settings section, in plugin order.
 */
export interface DesktopSettingsSection {
  /** Id of the contributing plugin. */
  id: string
  /** Absolute path to the section's Vue component. */
  component: string
  /** The Settings section it goes to; `general` when absent. */
  section?: PluginSettingsSectionId
}

/** What a plugin passes to `ctx.addAssistantPanel`. */
export interface DesktopAssistantPanelInput {
  /** The panel's title, also its toggle's tooltip, such as `Claude`. */
  label: string
  /** An Iconify icon name for the toggle, such as `i-lucide-sparkles`. */
  icon?: string
}

/**
 * The app's assistant panel, contributed by one plugin and collected through the
 * `desktop:assistant-panels` Nuxt hook: a component the shell shows on the right of every page.
 */
export interface DesktopAssistantPanel {
  /** Id of the contributing plugin. */
  id: string
  label: string
  icon?: string
  /** Absolute path to the panel's Vue component. */
  component: string
}

/** What a plugin passes to `ctx.addSettingsPage`. */
export interface DesktopSettingsPageInput {
  /** The entry's text in the Settings list and the command palette. */
  label: string
  /** An Iconify icon name, such as `i-lucide-notebook`. */
  icon?: string
}

/**
 * A plugin's own section of the Settings modal, collected through the `desktop:settings-pages`
 * Nuxt hook. Its id is the plugin id, which also names it in a `settings/<id>` deep link.
 * Entries render after the built-in sections, in plugin order.
 */
export interface DesktopSettingsPage {
  /** Id of the contributing plugin, and of the section. */
  id: string
  label: string
  icon?: string
  /** Absolute path to the section's Vue component. */
  component: string
}

/** What a plugin passes to `ctx.addNavItem`. */
export interface DesktopNavItemInput {
  /** The entry's text, also the command palette's "Go to" command. */
  label: string
  /** An Iconify icon name, such as `i-lucide-notebook`. */
  icon?: string
  /** A page of the plugin, relative to its page prefix or absolute; `/<id>` when absent. */
  to?: string
}

/**
 * A sidebar entry a plugin contributes, collected through the `desktop:nav-items` Nuxt hook.
 * Entries render after the built-in Home entry, in plugin order.
 */
export interface DesktopNavItem {
  /** Id of the contributing plugin. */
  id: string
  label: string
  icon?: string
  /** Absolute path of a page of the plugin. */
  to: string
}

/** The `meta` option of `defineDesktopPlugin`. */
export interface DesktopPluginMeta {
  /** Lowercase kebab-case id, e.g. `my-notes`. Drives every namespace. */
  id: string
  /** Nuxt module name. Defaults to `@nuxtbuilder/plugin-<id>`. */
  name?: string
  version?: string
  /** `nuxt.config` key for the plugin options. Defaults to the camelCase id. */
  configKey?: string
  /**
   * The plugin's own `import.meta.url`. Required to use `ctx.resolve` or a
   * relative `main.entry`.
   */
  url?: string
}

/** The `main` option of the app's `desktop` section. */
export interface DesktopAppMain {
  /** Path to the module, relative to the app root, such as `./desktop/main.ts`. */
  entry: string
  /** The IPC channels the module handles or pushes, each `plugin:app:<name>`; none when left out. */
  channels?: string[]
}

/**
 * The `desktop` section of an app's `nuxt.config`: how the Electron host runs the app.
 * Read at build time and handed to the host's main process. Every field is optional;
 * an app that declares none of them behaves like a plain windowed app.
 */
export interface DesktopAppConfig {
  /**
   * Run as a tray app: no window at start, keep running when every window closes and
   * no Dock icon on macOS. Defaults to `false` (one main window at start).
   */
  backgroundMode?: boolean
  /** The system tray icon the host registers for the app. */
  tray?: {
    /** Path to the tray icon image, relative to the app root. */
    icon?: string
    /** Tooltip shown when hovering the tray icon. */
    tooltip?: string
    /**
     * What a left click on the tray icon does. `'menu'` (the default) opens the tray menu.
     * `'toggle-window'` opens the main window, or closes it when it has focus; a right click
     * then opens the menu. `'popover'` opens or closes `popover`, a small window under the icon; a
     * right click then opens the menu. On Linux every click opens the menu: tray clicks are
     * unreliable there.
     */
    leftClick?: 'menu' | 'toggle-window' | 'popover'
    /**
     * The small window a left click opens under the tray icon, with `leftClick: 'popover'`. It
     * shows the app page `route`, such as `'/nudge'`, and hides when it loses focus, keeping its
     * page. Its size defaults to 360 × 480 pixels (`TRAY_POPOVER_SIZE`, within
     * `TRAY_POPOVER_BOUNDS`). The page usually sets `definePageMeta({ shell: false })`; on macOS
     * a page with a transparent background shows the system's popover material behind it.
     */
    popover?: {
      route: string
      width?: number
      height?: number
    }
  }
  /**
   * Tell the user of a newer release: the packaged app checks the latest published release of
   * the GitHub repository `github` (`'owner/name'`) a little after it starts, then every 6 hours,
   * and shows an update pill that opens the release page. It downloads and installs nothing.
   * No checks when left out, and none in dev.
   */
  updates?: {
    github: string
  }
  /**
   * The URL scheme of the app's deep links, such as `'acme-notes'`: `acme-notes://<page path>`
   * opens that page of the app, `acme-notes://settings[/<section>]` opens Settings. A link only
   * shows a page: its query and fragment are dropped. Packaging registers the scheme with the
   * system. Lowercase letters, digits, `+`, `-` and `.`, starting with a letter; not a scheme the
   * system or the web owns (`checkProtocolScheme`). No deep links when left out.
   */
  protocol?: string
  /**
   * The app's own main-process code, without making a plugin (ADR 0013): a module whose default
   * export is a `defineDesktopMain` register, as a plugin's `main.entry` is. It runs as the
   * contribution `"app"`, so its actions are `app__<name>` and its channels `plugin:app:<name>`.
   * Not handed to the host as config: it is built into the main bundle like a plugin's.
   */
  main?: DesktopAppMain
  /** Registering the app to open when the user logs in. */
  openAtLogin?: {
    /**
     * Whether open at login is on before the user changes it. Applied on first run
     * only; afterwards the operating system's login-item state is the source of truth.
     * Defaults to `false`.
     */
    default?: boolean
  }
}
