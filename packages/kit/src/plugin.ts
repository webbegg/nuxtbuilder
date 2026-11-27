import { dirname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { ModuleDefinition, ModuleOptions, Nuxt } from '@nuxt/schema'
import {
  addComponentsDir,
  addServerHandler,
  createResolver,
  defineNuxtModule,
  extendPages
} from 'nuxt/kit'
import {
  registerAssistantPanel,
  registerGeneralSettingsSection,
  registerMainContribution,
  registerNavItem,
  registerSettingsPage,
  registerTailwindSource,
  registerPlugin,
  registerRuntimeTypes,
  resolveMainContribution
} from './contribution'
import { assertPluginId, createNamespace, type PluginNamespace } from './namespace'
import { isPluginPagePath } from './shared'
import {
  PLUGIN_SETTINGS_SECTIONS,
  type DesktopAssistantPanelInput,
  type DesktopNavItemInput,
  type DesktopPluginMain,
  type DesktopSettingsPageInput,
  type DesktopPluginMeta,
  type PluginSettingsSectionId
} from './types'

type ModuleDef<TOptions extends ModuleOptions> = ModuleDefinition<TOptions, Partial<TOptions>, false>

export interface ServerRouteOptions {
  /** HTTP method; all methods when omitted. */
  method?: 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head' | 'options'
}

/** Handed to `setup`: namespaces derived from the id and thin enforcing wrappers. */
export interface DesktopPluginContext extends PluginNamespace {
  /** Resolves a path against the plugin's own location (`meta.url`). */
  resolve(...paths: string[]): string
  /**
   * `addServerHandler` restricted to the plugin namespace: `route` must start
   * with `apiPrefix`. `handler` may be absolute or relative to `meta.url`.
   */
  addServerRoute(route: string, handler: string, options?: ServerRouteOptions): void
  /** `addComponentsDir` with the PascalCase id as component prefix. */
  addComponentsDir(dir: string): void
  /**
   * Adds a section to the General section of the Settings modal: a Vue component, absolute or relative
   * to `meta.url`, rendered below the built-in settings. Can be called more than once.
   */
  addGeneralSettingsSection(component: string): void
  /**
   * Adds a section to a section of the Settings modal (`general`, `integrations` or
   * `notifications`): a Vue component, absolute or relative to `meta.url`, rendered below
   * that section's built-in settings. Can be called more than once.
   */
  addSettingsSection(section: PluginSettingsSectionId, component: string): void
  /**
   * Adds the plugin's own section to the Settings modal: an entry after the built-in sections,
   * in the command palette too, showing `component` (absolute or relative to `meta.url`). Its id
   * is the plugin id, so `<scheme>://settings/<id>` opens it. Once per plugin; an empty label,
   * a non-string icon or no component throws.
   */
  addSettingsPage(page: DesktopSettingsPageInput, component: string): void
  /**
   * Adds a page of the plugin, rendered in the app shell, and returns its path. `path` is
   * relative to `pagePrefix` (`'notes'` is `/<id>/notes`, `''` is `/<id>`); an absolute
   * path must already live under it. A path outside it, or with `.` or `..` segments,
   * throws. The page is named after its path (`<id>-notes`). `file` is a Vue component,
   * absolute or relative to `meta.url`.
   */
  addPage(path: string, file: string): string
  /**
   * `addPage` for a page an alert window shows (`alerts.open` in the main process): the
   * same prefix and checks, rendered without the app shell.
   */
  addAlertPage(path: string, file: string): string
  /**
   * Adds an entry to the app's sidebar, shown when the app turns the sidebar shell on
   * (`appConfig.shell.sidebar`), and a "Go to" command to the command palette. `to` is a
   * page of the plugin, relative to `pagePrefix` like `addPage` (default: `/<id>`); a path
   * outside it, or an empty label, throws. Can be called more than once; entries keep call order.
   */
  addNavItem(item: DesktopNavItemInput): void
  /**
   * Adds the app's assistant panel: `component` (absolute or relative to `meta.url`) shown by the
   * shell on the right of every page, with a navbar toggle and ⌘J. The panel reads what the user
   * is looking at with core's `useViewContext().snapshot()`. Once per plugin, and one plugin per
   * app (a second fails the build); an empty label, a non-string icon or no component throws.
   */
  addAssistantPanel(panel: DesktopAssistantPanelInput, component: string): void
}

export interface DesktopPluginOptions<TOptions extends ModuleOptions = ModuleOptions> {
  meta: DesktopPluginMeta
  /** Default options, merged under `nuxt.config[configKey]`. */
  defaults?: ModuleDef<TOptions>['defaults']
  /** Other Nuxt modules this plugin needs, as in `defineNuxtModule`. */
  moduleDependencies?: ModuleDef<TOptions>['moduleDependencies']
  /**
   * Main-process contribution; see `@nuxtbuilder/kit/main`. The resolved options go with
   * it and reach the main module as `ctx.options`, so they must be JSON-serializable.
   */
  main?: DesktopPluginMain
  /**
   * Build-time setup. Same `(options, nuxt)` arguments as a Nuxt module, plus
   * the plugin context. Plain `nuxt/kit` calls remain available.
   */
  setup?(options: TOptions, nuxt: Nuxt, ctx: DesktopPluginContext): void | Promise<void>
}

function createContext(
  namespace: PluginNamespace,
  url: string | undefined,
  nuxt: Pick<Nuxt, 'hook'>
): DesktopPluginContext {
  const { id, apiPrefix, pagePrefix, componentPrefix } = namespace

  const resolve = (...paths: string[]): string => {
    if (!url) {
      throw new Error(`Plugin "${id}": ctx.resolve needs meta.url (pass import.meta.url).`)
    }
    return createResolver(url).resolve(...paths)
  }
  const resolvePath = (path: string): string => (isAbsolute(path) ? path : resolve(path))

  /** A page path of the plugin, relative to `pagePrefix` or absolute; throws outside it. */
  const resolvePagePath = (path: string): { full: string; segments: string[] } => {
    const root = `/${id}`
    let full: string | undefined
    if (typeof path === 'string') {
      if (path.startsWith('/')) full = path
      else full = path === '' ? root : `${pagePrefix}${path}`
    }
    const segments = full?.split('/').slice(2) ?? []
    if (
      full === undefined ||
      !isPluginPagePath(id, full) ||
      segments.some((segment) => segment === '.' || segment === '..')
    ) {
      throw new Error(
        `Plugin "${id}": page path ${JSON.stringify(path)} must live under "${pagePrefix}".`
      )
    }
    return { full, segments }
  }

  const addPluginPage = (path: string, file: string, meta?: { shell: false }): string => {
    const { full, segments } = resolvePagePath(path)
    if (typeof file !== 'string' || file === '') {
      throw new Error(`Plugin "${id}": page "${full}" needs a component path.`)
    }
    const page = {
      name: [id, ...segments].join('-'),
      path: full,
      file: resolvePath(file),
      ...(meta && { meta })
    }
    extendPages((pages) => {
      pages.push(page)
    })
    return full
  }

  let assistantPanel = false
  let settingsPage = false

  return {
    ...namespace,
    resolve,
    addServerRoute(route, handler, options = {}) {
      if (!route.startsWith(apiPrefix) || route.split('/').includes('..')) {
        throw new Error(
          `Plugin "${id}": server route "${route}" must live under "${apiPrefix}".`
        )
      }
      addServerHandler({ route, ...options, handler: resolvePath(handler) })
    },
    addComponentsDir(dir) {
      addComponentsDir({ path: resolvePath(dir), prefix: componentPrefix })
    },
    addGeneralSettingsSection(component) {
      if (typeof component !== 'string' || component === '') {
        throw new Error(`Plugin "${id}": a settings section needs a component path.`)
      }
      registerGeneralSettingsSection(nuxt, { id, component: resolvePath(component) })
    },
    addSettingsSection(section, component) {
      if (!PLUGIN_SETTINGS_SECTIONS.includes(section)) {
        throw new Error(
          `Plugin "${id}": there is no Settings section "${String(section)}" to add to; use one of ${PLUGIN_SETTINGS_SECTIONS.join(', ')}.`
        )
      }
      if (typeof component !== 'string' || component === '') {
        throw new Error(`Plugin "${id}": a settings section needs a component path.`)
      }
      registerGeneralSettingsSection(nuxt, { id, component: resolvePath(component), section })
    },
    addAssistantPanel(panel, component) {
      const { label, icon } = panel ?? ({} as Partial<DesktopAssistantPanelInput>)
      if (typeof label !== 'string' || label.trim() === '') {
        throw new Error(`Plugin "${id}": an assistant panel needs a label.`)
      }
      if (icon !== undefined && (typeof icon !== 'string' || icon === '')) {
        throw new Error(`Plugin "${id}": assistant panel "${label}" has an icon that is not an icon name.`)
      }
      if (typeof component !== 'string' || component === '') {
        throw new Error(`Plugin "${id}": assistant panel "${label}" needs a component path.`)
      }
      if (assistantPanel) throw new Error(`Plugin "${id}": a plugin has one assistant panel; this one adds a second.`)
      assistantPanel = true
      registerAssistantPanel(nuxt, { id, label: label.trim(), ...(icon && { icon }), component: resolvePath(component) })
    },
    addSettingsPage(page, component) {
      const { label, icon } = page ?? ({} as Partial<DesktopSettingsPageInput>)
      if (typeof label !== 'string' || label.trim() === '') {
        throw new Error(`Plugin "${id}": a Settings page needs a label.`)
      }
      if (icon !== undefined && (typeof icon !== 'string' || icon === '')) {
        throw new Error(`Plugin "${id}": Settings page "${label}" has an icon that is not an icon name.`)
      }
      if (typeof component !== 'string' || component === '') {
        throw new Error(`Plugin "${id}": Settings page "${label}" needs a component path.`)
      }
      if (settingsPage) throw new Error(`Plugin "${id}": a plugin has one Settings page; this one adds a second.`)
      settingsPage = true
      registerSettingsPage(nuxt, { id, label: label.trim(), ...(icon && { icon }), component: resolvePath(component) })
    },
    addPage: (path, file) => addPluginPage(path, file),
    addAlertPage: (path, file) => addPluginPage(path, file, { shell: false }),
    addNavItem(item) {
      const { label, icon, to = '' } = item ?? ({} as Partial<typeof item>)
      if (typeof label !== 'string' || label.trim() === '') {
        throw new Error(`Plugin "${id}": a nav item needs a label.`)
      }
      if (icon !== undefined && (typeof icon !== 'string' || icon === '')) {
        throw new Error(`Plugin "${id}": nav item "${label}" has an icon that is not an icon name.`)
      }
      const { full } = resolvePagePath(to)
      registerNavItem(nuxt, { id, label: label.trim(), ...(icon && { icon }), to: full })
    }
  }
}

/**
 * Defines a desktop plugin: a Nuxt module with a validated id, namespaces
 * derived from it, and an optional Electron main-process contribution.
 * Validation errors are thrown when the plugin is defined.
 */
export function defineDesktopPlugin<TOptions extends ModuleOptions = ModuleOptions>(
  options: DesktopPluginOptions<TOptions>
) {
  const { meta, defaults, moduleDependencies, main, setup } = options
  assertPluginId(meta.id)
  const namespace = { ...createNamespace(meta.id), ...(meta.configKey && { configKey: meta.configKey }) }
  const contribution = main && resolveMainContribution(meta.id, main, meta.url)
  // The plugin's own directory, so classes used only in its components are generated.
  const tailwindSource = meta.url ? dirname(fileURLToPath(meta.url)) : undefined

  return defineNuxtModule<TOptions>({
    meta: {
      name: meta.name ?? `@nuxtbuilder/plugin-${meta.id}`,
      configKey: namespace.configKey,
      ...(meta.version !== undefined && { version: meta.version })
    },
    defaults,
    moduleDependencies,
    async setup(resolvedOptions, nuxt) {
      if (contribution) {
        // Left off when the app sets none, so the contribution is unchanged for option-less plugins.
        const options = Object.keys(resolvedOptions).length > 0 ? { options: resolvedOptions } : {}
        registerMainContribution(nuxt, { ...contribution, ...options })
      }
      if (tailwindSource) {
        registerTailwindSource(nuxt, tailwindSource)
        registerRuntimeTypes(nuxt, tailwindSource)
      }
      // After the others, so a plugin's own tests that read the first hook still find its main.
      registerPlugin(nuxt, meta.id)
      await setup?.(resolvedOptions, nuxt, createContext(namespace, meta.url, nuxt))
    }
  })
}
