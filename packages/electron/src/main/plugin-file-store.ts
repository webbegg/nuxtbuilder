import { join } from 'node:path'
import { errorMessage } from '@nuxtbuilder/kit/main'

/** The file operations a store needs, with file contents of type `D` (a string or a Buffer). */
export interface PluginFileFs<D> {
  readFile(path: string): Promise<D>
  writeFile(path: string, data: D, options: { mode: number }): Promise<void>
  rename(from: string, to: string): Promise<void>
  mkdir(path: string, options: { recursive: true }): Promise<unknown>
  rm(path: string, options: { force: true }): Promise<void>
}

/** How one plugin's values become a file's contents, and back. */
export interface PluginFileCodec<D, V> {
  /** The file name extension, such as `.json`. */
  extension: string
  /** Throws when the contents cannot be read; the store adds the plugin to the message. */
  decode(data: D): Record<string, V>
  /** May throw to refuse the write; the file is then left as it was. */
  encode(values: Record<string, V>, pluginId: string): D
}

export interface PluginFileStoreOptions<D, V> {
  /** Where the files live, one per plugin. */
  directory: string
  fs: PluginFileFs<D>
  codec: PluginFileCodec<D, V>
  /** What the files hold, for error messages: `Cannot read the <noun> of plugin "<id>"`. */
  noun: string
}

/** One plugin's values. */
export interface PluginFile<V> {
  get(key: string): Promise<V | undefined>
  set(key: string, value: V): Promise<void>
  delete(key: string): Promise<void>
}

/**
 * Keeps each plugin's values in one file, `<directory>/<plugin id><extension>`, written
 * through a temporary file and a rename, and readable by the user only (mode 0o600). The
 * file is read on every call and removed with its last value. Calls for one plugin are
 * serialized, so concurrent writes all land.
 */
export function createPluginFileStore<D, V>({
  directory,
  fs,
  codec,
  noun
}: PluginFileStoreOptions<D, V>): { forPlugin(id: string): PluginFile<V> } {
  const queues = new Map<string, Promise<unknown>>()

  function serialize<T>(id: string, run: () => Promise<T>): Promise<T> {
    const next = (queues.get(id) ?? Promise.resolve()).then(run)
    queues.set(
      id,
      next.catch(() => undefined)
    )
    return next
  }

  function forPlugin(id: string): PluginFile<V> {
    const filePath = join(directory, `${id}${codec.extension}`)
    const tmpPath = `${filePath}.tmp`

    async function read(): Promise<Map<string, V>> {
      let data: D
      try {
        data = await fs.readFile(filePath)
      } catch (error) {
        if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return new Map()
        throw error
      }
      try {
        return new Map(Object.entries(codec.decode(data)))
      } catch (error) {
        throw new Error(`Cannot read the ${noun} of plugin "${id}": ${errorMessage(error)}`, {
          cause: error
        })
      }
    }

    async function write(values: Map<string, V>): Promise<void> {
      const data = codec.encode(Object.fromEntries(values), id)
      await fs.mkdir(directory, { recursive: true })
      await fs.writeFile(tmpPath, data, { mode: 0o600 })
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
          // The last value goes with its file, so the codec is not needed.
          if (values.size === 0) await fs.rm(filePath, { force: true })
          else await write(values)
        })
    }
  }

  return { forPlugin }
}
