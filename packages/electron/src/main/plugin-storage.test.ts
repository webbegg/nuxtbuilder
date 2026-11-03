import { describe, expect, it } from 'vitest'
import { createPluginStorage, type PluginStorage, type PluginStorageFs } from './plugin-storage'

const DIR = '/data/plugin-storage'

/** An in-memory file system recording each call. */
interface FakeFs {
  fs: PluginStorageFs
  files: Map<string, string>
  /** The mode each file was created with. */
  modes: Map<string, number | undefined>
  calls: string[]
}

function createFakeFs(files = new Map<string, string>()): FakeFs {
  const calls: string[] = []
  const modes = new Map<string, number | undefined>()
  const enoent = (): Error => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  const fs: PluginStorageFs = {
    async readFile(path) {
      calls.push(`readFile:${path}`)
      const content = files.get(path)
      if (content === undefined) throw enoent()
      return content
    },
    async writeFile(path, data, { mode }) {
      calls.push(`writeFile:${path}`)
      files.set(path, data)
      modes.set(path, mode)
    },
    async rename(from, to) {
      calls.push(`rename:${from}->${to}`)
      const content = files.get(from)
      if (content === undefined) throw enoent()
      files.delete(from)
      files.set(to, content)
      modes.set(to, modes.get(from))
      modes.delete(from)
    },
    async mkdir(path) {
      calls.push(`mkdir:${path}`)
    },
    async rm(path) {
      calls.push(`rm:${path}`)
      files.delete(path)
    }
  }
  return { fs, files, modes, calls }
}

function setup(): FakeFs & { store: PluginStorage; open: () => PluginStorage } {
  const fake = createFakeFs()
  const open = (): PluginStorage => createPluginStorage({ directory: DIR, fs: fake.fs })
  return { ...fake, store: open(), open }
}

describe('createPluginStorage', () => {
  it('resolves undefined for a key that was never stored', async () => {
    const { store } = setup()
    await expect(store.forPlugin('google-calendar').get('handled')).resolves.toBeUndefined()
  })

  it('keeps JSON values across a restart, as readable JSON in the plugin file', async () => {
    const { store, open, files } = setup()
    await store.forPlugin('google-calendar').set('handled', { standup: 1700000000000 })

    await expect(open().forPlugin('google-calendar').get('handled')).resolves.toEqual({
      standup: 1700000000000
    })
    expect(JSON.parse(files.get(`${DIR}/google-calendar.json`)!)).toEqual({
      version: 1,
      values: { handled: { standup: 1700000000000 } }
    })
  })

  it('writes through a temporary file and a rename', async () => {
    const { store, calls } = setup()
    await store.forPlugin('hello').set('count', 1)
    expect(calls.filter((call) => !call.startsWith('readFile'))).toEqual([
      `mkdir:${DIR}`,
      `writeFile:${DIR}/hello.json.tmp`,
      `rename:${DIR}/hello.json.tmp->${DIR}/hello.json`
    ])
  })

  it('creates the file readable and writable by the user only (mode 0o600)', async () => {
    const { store, modes } = setup()
    await store.forPlugin('hello').set('count', 1)
    expect(modes.get(`${DIR}/hello.json`)).toBe(0o600)
  })

  it('returns a fresh copy, so changing it does not change what is stored', async () => {
    const storage = setup().store.forPlugin('hello')
    const value = { items: ['a'] }
    await storage.set('list', value)
    value.items.push('b')
    const read = (await storage.get('list')) as { items: string[] }
    read.items.push('c')
    await expect(storage.get('list')).resolves.toEqual({ items: ['a'] })
  })

  it("keeps each plugin's values apart", async () => {
    const { store } = setup()
    await store.forPlugin('a').set('key', 'from a')
    await expect(store.forPlugin('b').get('key')).resolves.toBeUndefined()
    await expect(store.forPlugin('a').get('key')).resolves.toBe('from a')
  })

  it('keeps every value of writes made at the same time', async () => {
    const storage = setup().store.forPlugin('hello')
    await Promise.all([storage.set('one', 1), storage.set('two', 2), storage.set('three', 3)])
    await expect(
      Promise.all(['one', 'two', 'three'].map((key) => storage.get(key)))
    ).resolves.toEqual([1, 2, 3])
  })

  it('deletes a key, and the file with the last key', async () => {
    const { store, files } = setup()
    const storage = store.forPlugin('hello')
    await storage.set('one', 1)
    await storage.set('two', 2)

    await storage.delete('one')
    await expect(storage.get('one')).resolves.toBeUndefined()
    await expect(storage.get('two')).resolves.toBe(2)

    await storage.delete('two')
    expect(files.has(`${DIR}/hello.json`)).toBe(false)
    await expect(storage.delete('missing')).resolves.toBeUndefined()
  })

  it('treats keys named like object built-ins as ordinary keys', async () => {
    const storage = setup().store.forPlugin('hello')
    await storage.set('other', 1)
    await expect(storage.get('toString')).resolves.toBeUndefined()
    await storage.set('constructor', 'value')
    await expect(storage.get('constructor')).resolves.toBe('value')
  })

  it('rejects, naming the plugin, when its file is not valid JSON', async () => {
    const { store, files } = setup()
    files.set(`${DIR}/hello.json`, '{not json')
    await expect(store.forPlugin('hello').get('key')).rejects.toThrow(
      /Cannot read the storage of plugin "hello"/
    )
  })
})
