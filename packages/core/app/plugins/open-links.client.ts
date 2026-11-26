import pluginSettingsPages from '#build/desktop/settings-pages'
import { handleOpenLinks, shellPagePath } from '../utils/open-links'
import { settingsSections } from '../utils/settings-sections'

// The app's deep links (`desktop.protocol`), opened by the desktop host in the main window.
export default defineNuxtPlugin(() => {
  const router = useRouter()
  const settings = useSettings()
  handleOpenLinks(useDesktop(), {
    page: path => shellPagePath(target => router.resolve(target), path),
    navigate: path => void router.push(path),
    openSettings: section => settings.open(section),
    settingsSections: settingsSections(pluginSettingsPages)
  })
})
