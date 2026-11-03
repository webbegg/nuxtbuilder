import type { DesktopSecrets } from '@nuxtbuilder/kit/main'
import { createPluginFileStore } from './plugin-file-store'

/** The part of Electron's `safeStorage` the store needs, injected so it can be faked. */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
  /** Linux only: which password store backs the encryption. */
  getSelectedStorageBackend?(): string
}

/** The file operations the store needs, injected so tests can use an in-memory fake. */
export interface SecretStoreFs {
  readFile(path: string): Promise<Buffer>
  writeFile(path: string, data: Buffer, options: { mode: number }): Promise<void>
  rename(from: string, to: string): Promise<void>
  mkdir(path: string, options: { recursive: true }): Promise<unknown>
  rm(path: string, options: { force: true }): Promise<void>
}

export interface SecretStoreOptions {
  /** Where the encrypted files live, one per plugin (the app's user data `secrets` folder). */
  directory: string
  fs: SecretStoreFs
  safeStorage: SafeStorageLike
  platform: NodeJS.Platform
}

export interface SecretStore {
  /** The secrets of plugin `id`; it cannot reach another plugin's values. */
  forPlugin(id: string): DesktopSecrets
}

/** On-disk shape, before encryption. */
interface SecretFile {
  version: 1
  values: Record<string, string>
}

/**
 * Creates the host's encrypted secret store. Each plugin's values are kept as one JSON
 * document encrypted with `safeStorage` (the OS keychain) in `<directory>/<plugin id>.bin`,
 * readable by the user only even though it is encrypted. Writes for one plugin are serialized.
 */
export function createSecretStore({
  directory,
  fs,
  safeStorage,
  platform
}: SecretStoreOptions): SecretStore {
  /**
   * Whether values can be encrypted for real. On Linux, `safeStorage` falls back to the
   * `basic_text` backend (a key hardcoded in Chromium) when no keyring is found; that is
   * not encryption, so it counts as unavailable.
   */
  function encryptionAvailable(): boolean {
    if (!safeStorage.isEncryptionAvailable()) return false
    if (platform !== 'linux') return true
    const backend = safeStorage.getSelectedStorageBackend?.()
    return backend !== 'basic_text' && backend !== 'unknown'
  }

  const files = createPluginFileStore<Buffer, string>({
    directory,
    fs,
    noun: 'secrets',
    codec: {
      extension: '.bin',
      decode: (data) => (JSON.parse(safeStorage.decryptString(data)) as SecretFile).values,
      encode(values, pluginId) {
        if (!encryptionAvailable()) {
          throw new Error(
            `Cannot store a secret for plugin "${pluginId}": the operating system offers no ` +
              'encryption (safeStorage), and secrets are never stored in plaintext.'
          )
        }
        return safeStorage.encryptString(
          JSON.stringify({ version: 1, values } satisfies SecretFile)
        )
      }
    }
  })

  return { forPlugin: (id) => files.forPlugin(id) }
}
