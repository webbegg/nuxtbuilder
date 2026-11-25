import { handleOpenLinks } from '../utils/open-links'

// The app's deep links (`desktop.protocol`), opened by the desktop host in the main window.
export default defineNuxtPlugin(() => {
  const router = useRouter()
  const settings = useSettings()
  handleOpenLinks(useDesktop(), {
    route: (path) => {
      const resolved = router.resolve(path)
      // An alert page (`shell: false`) has its own window, not the main one.
      return resolved.matched.length > 0 ? { shell: resolved.meta.shell !== false } : undefined
    },
    navigate: path => void router.push(path),
    openSettings: section => settings.open(section)
  })
})
