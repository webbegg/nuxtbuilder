import { join } from 'node:path'
import type { DesktopStorage } from '@nuxtbuilder/kit/main'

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
 * values are one JSON document in `<directory>/<plugin id>.json`, written through a
 * temporary file and a rename. Calls for one plugin are serialized, so concurrent writes
 * all land.
 */
export function createPluginStorage({ directory, fs }: PluginStorageOptions): PluginStorage {
  const queues = new Map<string, Promise<unknown>>()

  function serialize<T>(id: string, run: () => Promise<T>): Promise<T> {
    const next = (queues.get(id) ?? Promise.resolve()).then(run)
    queues.set(
      id,
      next.catch(() => undefined)
    )
    return next
  }

  function forPlugin(id: string): DesktopStorage {
    const filePath = join(directory, `${id}.json`)
    const tmpPath = `${filePath}.tmp`

    async function read(): Promise<Map<string, unknown>> {
      let text: string
      try {
        text = await fs.readFile(filePath, 'utf8')
      } catch (error) {
        if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return new Map()
        throw error
      }
      try {
        return new Map(Object.entries((JSON.parse(text) as StorageFile).values))
      } catch (error) {
        throw new Error(
          `Cannot read the storage of plugin "${id}": ${error instanceof Error ? error.message : String(error)}`,
          { cause: error }
        )
      }
    }

    async function write(values: Map<string, unknown>): Promise<void> {
      const file: StorageFile = { version: 1, values: Object.fromEntries(values) }
      await fs.mkdir(directory, { recursive: true })
      // Only the user may read it: plugins keep account data here too.
      await fs.writeFile(tmpPath, JSON.stringify(file), { encoding: 'utf8', mode: 0o600 })
      await fs.rename(tmpPath, filePath)
    }

    return {
      // Read from the file every time, so the caller gets its own copy.
      get: (key) => serialize(id, async () => (await read()).get(key)),
      set: (key, value) =>
        serialize(id, async () => {
          const values = await read()
          // A round trip through JSON stores a copy the caller cannot change afterwards.
          values.set(key, JSON.parse(JSON.stringify(value)))
          await write(values)
        }),
      delete: (key) =>
        serialize(id, async () => {
          const values = await read()
          if (!values.delete(key)) return
          if (values.size === 0) await fs.rm(filePath, { force: true })
          else await write(values)
        })
    }
  }

  return { forPlugin }
}
