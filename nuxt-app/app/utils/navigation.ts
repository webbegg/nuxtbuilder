import type { NavigationMenuItem } from '@nuxt/ui'

/** Sidebar entries. The app intentionally exposes only Home and Settings. */
export const NAVIGATION_ITEMS = [
  { label: 'Home', icon: 'i-lucide-house', to: '/' },
  { label: 'Settings', icon: 'i-lucide-settings', to: '/settings/appearance' }
] as const satisfies readonly NavigationMenuItem[]
