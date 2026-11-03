import { describe, expect, it, vi } from 'vitest'
import type { DesktopSecrets } from '@nuxtbuilder/kit/main'
import {
  createSecretStore,
  type SafeStorageLike,
  type SecretStore,
  type SecretStoreFs
} from './secret-store'

const DIR = '/data/secrets'

/** An in-memory file system recording each call. */
interface FakeFs {
  fs: SecretStoreFs
  files: Map<string, Buffer>
  /** The mode each file was created with. */
  modes: Map<string, number | undefined>
  calls: string[]
}

function createFakeFs(files = new Map<string, Buffer>()): FakeFs {
  const calls: string[] = []
  const modes = new Map<string, number | undefined>()
  const enoent = (): Error => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  const fs: SecretStoreFs = {
    async readFile(path) {
      calls.push(`readFile:${path}`)
      const content = files.get(path)
      if (content === undefined) throw enoent()
      return content
    },
    async writeFile(path, data, { mode }) {
      calls.push(`writeFile:${path}`)
      files.set(path, Buffer.from(data))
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

/**
 * A fake `safeStorage`: "encrypts" by base64-encoding the reversed text behind a marker,
 * so a test can tell stored bytes are not the plaintext and decryption can fail.
 */
function fakeSafeStorage(options: { available?: boolean; backend?: string } = {}): SafeStorageLike {
  const { available = true, backend = 'gnome_libsecret' } = options
  const storage: SafeStorageLike = {
    isEncryptionAvailable: vi.fn(() => available),
    encryptString: vi.fn((text: string) =>
      Buffer.from(`enc:${Buffer.from([...text].reverse().join('')).toString('base64')}`)
    ),
    decryptString: vi.fn((data: Buffer) => {
      const text = data.toString()
      if (!text.startsWith('enc:')) throw new Error('Error while decrypting the ciphertext')
      return [...Buffer.from(text.slice(4), 'base64').toString()].reverse().join('')
    }),
    getSelectedStorageBackend: vi.fn(() => backend)
  }
  return storage
}

function setup(
  options: { available?: boolean; backend?: string; platform?: NodeJS.Platform } = {}
): FakeFs & { safeStorage: SafeStorageLike; store: SecretStore; open: () => SecretStore } {
  const files = createFakeFs()
  const safeStorage = fakeSafeStorage(options)
  const open = (): SecretStore =>
    createSecretStore({
      directory: DIR,
      fs: files.fs,
      safeStorage,
      platform: options.platform ?? 'darwin'
    })
  return { ...files, safeStorage, store: open(), open }
}

describe('secret store', () => {
  it('stores a value encrypted in the plugin file and reads it back after a restart', async () => {
    const { store, files, open } = setup()

    await store.forPlugin('google-calendar').set('session', '{"refreshToken":"r-1"}')

    const stored = files.get(`${DIR}/google-calendar.bin`)
    expect(stored).toBeDefined()
    expect(stored!.toString()).not.toContain('r-1')
    await expect(store.forPlugin('google-calendar').get('session')).resolves.toBe(
      '{"refreshToken":"r-1"}'
    )
    await expect(open().forPlugin('google-calendar').get('session')).resolves.toBe(
      '{"refreshToken":"r-1"}'
    )
  })

  describe('when the OS offers no encryption', () => {
    const REFUSAL =
      'Cannot store a secret for plugin "google-calendar": the operating system offers no ' +
      'encryption (safeStorage), and secrets are never stored in plaintext.'

    it('refuses to store and writes nothing', async () => {
      const { store, files, calls, safeStorage } = setup({ available: false })

      await expect(store.forPlugin('google-calendar').set('session', 'tokens')).rejects.toThrow(
        REFUSAL
      )
      expect(files.size).toBe(0)
      expect(calls.filter((call) => call.startsWith('writeFile'))).toEqual([])
      expect(safeStorage.encryptString).not.toHaveBeenCalled()
    })

    it('refuses on Linux when the only backend is the basic_text store (a hardcoded key)', async () => {
      const { store, files } = setup({ platform: 'linux', backend: 'basic_text' })

      await expect(store.forPlugin('google-calendar').set('session', 'tokens')).rejects.toThrow(
        REFUSAL
      )
      expect(files.size).toBe(0)
    })

    it('stores on Linux with a real keyring backend', async () => {
      const { store } = setup({ platform: 'linux', backend: 'kwallet6' })

      await store.forPlugin('google-calendar').set('session', 'tokens')
      await expect(store.forPlugin('google-calendar').get('session')).resolves.toBe('tokens')
    })

    it('reads nothing when nothing was stored', async () => {
      const { store } = setup({ available: false })

      await expect(store.forPlugin('google-calendar').get('session')).resolves.toBeUndefined()
    })
  })

  it('creates the file readable and writable by the user only (mode 0o600)', async () => {
    const { store, modes } = setup()
    await store.forPlugin('hello').set('token', 'abc')
    expect(modes.get(`${DIR}/hello.bin`)).toBe(0o600)
  })

  it('keeps each plugin in its own namespace and file', async () => {
    const { store, files } = setup()

    await store.forPlugin('google-calendar').set('session', 'mine')
    await store.forPlugin('hello').set('other', 'theirs')

    await expect(store.forPlugin('hello').get('session')).resolves.toBeUndefined()
    await expect(store.forPlugin('google-calendar').get('other')).resolves.toBeUndefined()
    expect([...files.keys()].sort()).toEqual([`${DIR}/google-calendar.bin`, `${DIR}/hello.bin`])
  })

  describe('delete', () => {
    it('removes one key and keeps the others', async () => {
      const { store } = setup()
      const secrets = store.forPlugin('google-calendar')
      await secrets.set('session', 'tokens')
      await secrets.set('sync', 'state')

      await secrets.delete('session')

      await expect(secrets.get('session')).resolves.toBeUndefined()
      await expect(secrets.get('sync')).resolves.toBe('state')
    })

    it('removes the file with the last key, even when encryption became unavailable', async () => {
      const files = new Map<string, Buffer>()
      const store = (available: boolean): DesktopSecrets =>
        createSecretStore({
          directory: DIR,
          fs: createFakeFs(files).fs,
          safeStorage: fakeSafeStorage({ available }),
          platform: 'darwin'
        }).forPlugin('google-calendar')
      await store(true).set('session', 'tokens')

      await store(false).delete('session')

      expect(files.size).toBe(0)
    })

    it('does nothing when the key is not stored', async () => {
      const { store, calls } = setup()

      await store.forPlugin('google-calendar').delete('session')

      expect(calls.filter((call) => /^(writeFile|rename|rm)/.test(call))).toEqual([])
    })
  })

  it('rejects, naming the plugin, when the stored file cannot be decrypted', async () => {
    const { store, files } = setup()
    files.set(`${DIR}/google-calendar.bin`, Buffer.from('garbage'))

    await expect(store.forPlugin('google-calendar').get('session')).rejects.toThrow(
      'Cannot read the secrets of plugin "google-calendar": Error while decrypting the ciphertext'
    )
  })

  it('serializes writes, so concurrent sets all land', async () => {
    const { store } = setup()
    const secrets = store.forPlugin('google-calendar')

    await Promise.all([secrets.set('a', '1'), secrets.set('b', '2'), secrets.set('c', '3')])

    await expect(Promise.all(['a', 'b', 'c'].map((key) => secrets.get(key)))).resolves.toEqual([
      '1',
      '2',
      '3'
    ])
  })

  it('treats keys named like object properties as plain keys', async () => {
    const { store } = setup()
    const secrets = store.forPlugin('google-calendar')

    await expect(secrets.get('toString')).resolves.toBeUndefined()
    await secrets.set('__proto__', 'value')
    await expect(secrets.get('__proto__')).resolves.toBe('value')
  })
})
