import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

/** The plugin id rule of the kit (lowercase kebab-case): no dots, separators or empty ids. */
const PLUGIN_ID_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

export interface PluginDataDirectoriesOptions {
  /** The folder holding one folder per plugin (the app's user data `plugin-data` folder). */
  directory: string
}

export interface PluginDataDirectories {
  /**
   * Creates the data directory of plugin `id`, `<directory>/<id>`, when it does not exist yet
   * (readable by the user only) and resolves with its path. Rejects for an id that is not
   * lowercase kebab-case, so an id can never name a folder outside `directory` or another
   * plugin's folder.
   */
  forPlugin(id: string): Promise<string>
}

/** Creates the host's per-plugin data directories, where plugins keep their own files. */
export function createPluginDataDirectories({
  directory
}: PluginDataDirectoriesOptions): PluginDataDirectories {
  return {
    async forPlugin(id) {
      if (!PLUGIN_ID_PATTERN.test(id)) {
        throw new Error(
          `Cannot create a data directory for the plugin id ${JSON.stringify(id)}: ` +
            'plugin ids are lowercase kebab-case.'
        )
      }
      const path = join(directory, id)
      await mkdir(path, { recursive: true, mode: 0o700 })
      return path
    }
  }
}
