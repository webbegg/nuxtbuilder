// Entry point `@nuxtbuilder/kit`: the build-time authoring API (runs in Nuxt).
// Main-process helpers live in `@nuxtbuilder/kit/main`.

export { defineDesktopPlugin } from './plugin'
export { APP_MAIN_ID, resolveAppMain } from './contribution'
export type {
  DesktopPluginContext,
  DesktopPluginOptions,
  ServerRouteOptions
} from './plugin'
export type { PluginNamespace } from './namespace'
export type {
  DesktopAppConfig,
  DesktopAppMain,
  DesktopAssistantPanel,
  DesktopAssistantPanelInput,
  DesktopMainContribution,
  DesktopNavItem,
  DesktopNavItemInput,
  DesktopPluginMain,
  DesktopPluginMeta,
  DesktopPluginOptionValues,
  DesktopSettingsPage,
  DesktopSettingsPageInput,
  DesktopSettingsSection,
  PluginSettingsSectionId
} from './types'
export { PLUGIN_SETTINGS_SECTIONS } from './types'
export { defineDesktopMain } from './main'
export type {
  DesktopMainContext,
  DesktopMainHandler,
  DesktopMainRegister,
  IpcMainInvokeEventLike
} from './main'
