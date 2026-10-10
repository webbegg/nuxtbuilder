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
}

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
