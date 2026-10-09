/** True when an IPC message comes from a frame served by the Nuxt origin. */
export function isTrustedSender(frameUrl: string | undefined, trustedOrigin: string): boolean {
  if (!frameUrl) return false
  try {
    return new URL(frameUrl).origin === trustedOrigin
  } catch {
    return false
  }
}
