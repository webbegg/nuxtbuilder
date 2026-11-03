import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPluginDataDirectories } from './plugin-data-directory'

let root: string
let directory: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'plugin-data-directory-test-'))
  directory = join(root, 'plugin-data')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('createPluginDataDirectories', () => {
  it("creates the plugin's own folder inside the data folder and resolves with its path", async () => {
    const path = await createPluginDataDirectories({ directory }).forPlugin('my-notes')

    expect(path).toBe(join(directory, 'my-notes'))
    expect((await stat(path)).isDirectory()).toBe(true)
  })

  it('gives two plugins two different folders', async () => {
    const directories = createPluginDataDirectories({ directory })

    const a = await directories.forPlugin('a')
    const b = await directories.forPlugin('b')

    expect(a).not.toBe(b)
    expect((await stat(a)).isDirectory()).toBe(true)
    expect((await stat(b)).isDirectory()).toBe(true)
  })

  it('keeps what the plugin wrote when its folder already exists', async () => {
    const directories = createPluginDataDirectories({ directory })
    const path = await directories.forPlugin('my-notes')
    await writeFile(join(path, 'cache.json'), '{}')

    await expect(directories.forPlugin('my-notes')).resolves.toBe(path)
    expect((await stat(join(path, 'cache.json'))).isFile()).toBe(true)
  })

  it('makes the folder readable by the user only', async () => {
    const path = await createPluginDataDirectories({ directory }).forPlugin('my-notes')

    expect((await stat(path)).mode & 0o777).toBe(0o700)
  })

  it.each(['', '.', '..', '../escape', 'a/b', 'a\\b', '/abs', 'My-Notes', 'a\0b', 'a..b'])(
    'refuses the plugin id %j, so no plugin can reach outside its own folder',
    async (id) => {
      await expect(createPluginDataDirectories({ directory }).forPlugin(id)).rejects.toThrow(
        `Cannot create a data directory for the plugin id ${JSON.stringify(id)}`
      )
      await expect(stat(join(root, 'escape'))).rejects.toThrow()
    }
  )
})
