import { join } from 'node:path'
import type { DesktopSecrets } from '@nuxtbuilder/kit/main'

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
 * written through a temporary file and a rename. Writes for one plugin are serialized.
 */
export function createSecretStore({
  directory,
  fs,
  safeStorage,
  platform
}: SecretStoreOptions): SecretStore {
  const queues = new Map<string, Promise<unknown>>()

  function serialize<T>(id: string, run: () => Promise<T>): Promise<T> {
    const next = (queues.get(id) ?? Promise.resolve()).then(run)
    queues.set(
      id,
      next.catch(() => undefined)
    )
    return next
  }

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

  function forPlugin(id: string): DesktopSecrets {
    const filePath = join(directory, `${id}.bin`)
    const tmpPath = `${filePath}.tmp`

    async function read(): Promise<Map<string, string>> {
      let data: Buffer
      try {
        data = await fs.readFile(filePath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return new Map()
        throw error
      }
      try {
        const parsed = JSON.parse(safeStorage.decryptString(data)) as SecretFile
        return new Map(Object.entries(parsed.values))
      } catch (error) {
        throw new Error(
          `Cannot read the secrets of plugin "${id}": ${error instanceof Error ? error.message : String(error)}`,
          { cause: error }
        )
      }
    }

    async function write(values: Map<string, string>): Promise<void> {
      if (!encryptionAvailable()) {
        throw new Error(
          `Cannot store a secret for plugin "${id}": the operating system offers no ` +
            'encryption (safeStorage), and secrets are never stored in plaintext.'
        )
      }
      const file: SecretFile = { version: 1, values: Object.fromEntries(values) }
      await fs.mkdir(directory, { recursive: true })
      // Only the user may read it, even though it is encrypted.
      await fs.writeFile(tmpPath, safeStorage.encryptString(JSON.stringify(file)), { mode: 0o600 })
      await fs.rename(tmpPath, filePath)
    }

    return {
      get: (key) => serialize(id, async () => (await read()).get(key)),
      set: (key, value) =>
        serialize(id, async () => {
          const values = await read()
          values.set(key, value)
          await write(values)
        }),
      delete: (key) =>
        serialize(id, async () => {
          const values = await read()
          if (!values.delete(key)) return
          // The last value goes with its file, which needs no encryption.
          if (values.size === 0) await fs.rm(filePath, { force: true })
          else await write(values)
        })
    }
  }

  return { forPlugin }
}
