import type { DesktopStorage } from '@nuxtbuilder/kit/main'
import { createPluginFileStore } from './plugin-file-store'

/** The file operations the storage needs, injected so tests can use an in-memory fake. */
export interface PluginStorageFs {
  readFile(path: string, encoding: 'utf8'): Promise<string>
  writeFile(path: string, data: string, options: { encoding: 'utf8'; mode: number }): Promise<void>
  rename(from: string, to: string): Promise<void>
  mkdir(path: string, options: { recursive: true }): Promise<unknown>
  rm(path: string, options: { force: true }): Promise<void>
}

export interface PluginStorageOptions {
  /** Where the files live, one per plugin (the app's user data `plugin-storage` folder). */
  directory: string
  fs: PluginStorageFs
}

export interface PluginStorage {
  /** The storage of plugin `id`; it cannot reach another plugin's values. */
  forPlugin(id: string): DesktopStorage
}

/** On-disk shape. */
interface StorageFile {
  version: 1
  values: Record<string, unknown>
}

/**
 * Creates the host's plain plugin storage, for values that are not secret. Each plugin's
 * values are one JSON document in `<directory>/<plugin id>.json`, readable by the user only
 * (plugins keep account data here too). Calls for one plugin are serialized, so concurrent
 * writes all land.
 */
export function createPluginStorage({ directory, fs }: PluginStorageOptions): PluginStorage {
  const files = createPluginFileStore<string, unknown>({
    directory,
    noun: 'storage',
    fs: {
      readFile: (path) => fs.readFile(path, 'utf8'),
      writeFile: (path, data, { mode }) => fs.writeFile(path, data, { encoding: 'utf8', mode }),
      rename: (from, to) => fs.rename(from, to),
      mkdir: (path, options) => fs.mkdir(path, options),
      rm: (path, options) => fs.rm(path, options)
    },
    codec: {
      extension: '.json',
      decode: (text) => (JSON.parse(text) as StorageFile).values,
      encode: (values) => JSON.stringify({ version: 1, values } satisfies StorageFile)
    }
  })

  return {
    forPlugin(id) {
      const file = files.forPlugin(id)
      return {
        // Read from the file every time, so the caller gets its own copy.
        get: (key) => file.get(key),
        // A round trip through JSON stores a copy the caller cannot change afterwards.
        set: async (key, value) => file.set(key, JSON.parse(JSON.stringify(value))),
        delete: (key) => file.delete(key)
      }
    }
  }
}
