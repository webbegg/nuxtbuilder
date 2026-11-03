import { defineDesktopMain } from '@nuxtbuilder/kit/main'
import { API_KEY_CHANNELS, apiKeyProblem, type ApiKeyStatus } from './api-key'

/** The `secrets` key the user's Anthropic API key is stored under. */
const API_KEY_SECRET = 'anthropic-api-key'

/**
 * The plugin's main module. It keeps the user's Anthropic API key in the plugin's encrypted
 * `secrets` and lets Settings set, replace and remove it. No channel ever answers the key:
 * each one answers only whether a key is set (`ApiKeyStatus`).
 */
export default defineDesktopMain(({ handle, secrets }) => {
  const status = async (): Promise<ApiKeyStatus> => ({
    set: (await secrets.get(API_KEY_SECRET)) !== undefined
  })

  handle(API_KEY_CHANNELS.status, () => status())

  handle(API_KEY_CHANNELS.set, async (_event, key) => {
    // The key comes from the renderer: check it, and never echo it in an error.
    const problem = apiKeyProblem(key)
    if (problem !== undefined || typeof key !== 'string') {
      throw new Error(`Plugin "ai-chat" cannot store the API key: ${problem}`)
    }
    await secrets.set(API_KEY_SECRET, key.trim())
    return status()
  })

  handle(API_KEY_CHANNELS.remove, async () => {
    await secrets.delete(API_KEY_SECRET)
    return status()
  })
})
