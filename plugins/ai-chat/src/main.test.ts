import { describe, expect, it, vi } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import register from './main'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/settings/general' } }
const KEY = 'sk-ant-api03-test-key-0123456789'

/** Registers the main module against a fake context whose secrets live in `secretValues`. */
async function setup(secretValues = new Map<string, string>()) {
  const ctx = fakeDesktopMainContext({}, { secretValues })
  await register(ctx)
  const call = (channel: string, ...args: unknown[]) => {
    const handler = ctx.handlers.get(channel)
    if (!handler) throw new Error(`no handler on ${channel}`)
    return handler(EVENT, ...args)
  }
  return { ctx, call }
}

describe('ai-chat API key channels', () => {
  it('reports that no key is set when the secrets hold none', async () => {
    const { call } = await setup()
    expect(await call('plugin:ai-chat:api-key')).toEqual({ set: false })
  })

  it('stores a key in the secrets, trimmed, and then reports it set', async () => {
    const { ctx, call } = await setup()

    expect(await call('plugin:ai-chat:set-api-key', `  ${KEY}\n`)).toEqual({ set: true })

    expect([...ctx.secretValues.values()]).toEqual([KEY])
    expect(await call('plugin:ai-chat:api-key')).toEqual({ set: true })
  })

  it('replaces a stored key with a new one', async () => {
    const { ctx, call } = await setup()
    await call('plugin:ai-chat:set-api-key', KEY)

    expect(await call('plugin:ai-chat:set-api-key', 'sk-ant-api03-other-key')).toEqual({ set: true })

    expect([...ctx.secretValues.values()]).toEqual(['sk-ant-api03-other-key'])
  })

  it('removes the stored key and then reports none set', async () => {
    const { ctx, call } = await setup()
    await call('plugin:ai-chat:set-api-key', KEY)

    expect(await call('plugin:ai-chat:remove-api-key')).toEqual({ set: false })

    expect(ctx.secretValues.size).toBe(0)
    expect(await call('plugin:ai-chat:api-key')).toEqual({ set: false })
  })

  it('removes nothing, without failing, when no key is set', async () => {
    const { call } = await setup()
    expect(await call('plugin:ai-chat:remove-api-key')).toEqual({ set: false })
  })

  it.each([
    ['no key', undefined],
    ['an empty key', ''],
    ['a blank key', ' \n\t '],
    ['a number', 42],
    ['an object', { key: KEY }],
    ['an array', [KEY]],
    ['a key with a space inside', 'sk-ant-api03 secret-part'],
    ['a key with a line break inside', 'sk-ant-api03\nsecret-part'],
    ['a key with a non-ASCII character', 'sk-ant-api03-sécret'],
    ['an oversized key', `sk-ant-${'x'.repeat(1024)}`]
  ])('rejects %s, keeping the stored key', async (_name, value) => {
    const { ctx, call } = await setup()
    await call('plugin:ai-chat:set-api-key', KEY)

    const error = await Promise.resolve(call('plugin:ai-chat:set-api-key', value)).catch(
      (cause: unknown) => cause
    )

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/API key/)
    expect([...ctx.secretValues.values()]).toEqual([KEY])
  })

  it('never repeats the rejected value in the error', async () => {
    const { call } = await setup()
    const value = 'sk-ant-api03 almost-a-key'

    const error = await Promise.resolve(call('plugin:ai-chat:set-api-key', value)).catch(
      (cause: unknown) => cause as Error
    )

    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).not.toContain('almost-a-key')
  })

  it('fails, storing nothing, when the system cannot encrypt the key', async () => {
    const ctx = fakeDesktopMainContext({}, { spy: vi.fn })
    vi.mocked(ctx.secrets.set).mockRejectedValueOnce(
      new Error(
        'Cannot store a secret for plugin "ai-chat": the operating system offers no encryption ' +
          '(safeStorage), and secrets are never stored in plaintext.'
      )
    )
    await register(ctx)
    const call = (channel: string, ...args: unknown[]) => ctx.handlers.get(channel)!(EVENT, ...args)

    await expect(call('plugin:ai-chat:set-api-key', KEY)).rejects.toThrow(/no encryption/)
    expect(await call('plugin:ai-chat:api-key')).toEqual({ set: false })
  })

  it('never answers the key on any channel, nor in any error', async () => {
    const { ctx, call } = await setup()
    await call('plugin:ai-chat:set-api-key', KEY)

    // Every channel the module handles, with no argument and with the key itself.
    const answers: unknown[] = []
    for (const channel of ctx.handlers.keys()) {
      for (const args of [[], [KEY]]) {
        answers.push(
          await Promise.resolve()
            .then(() => call(channel, ...args))
            .catch((error: unknown) =>
              error instanceof Error ? error.message : error
            )
        )
      }
    }

    expect(answers.length).toBeGreaterThan(0)
    for (const answer of answers) expect(JSON.stringify(answer) ?? '').not.toContain(KEY)
  })

  it('keeps the key across a restart', async () => {
    const secretValues = new Map<string, string>()
    await (await setup(secretValues)).call('plugin:ai-chat:set-api-key', KEY)

    const { call } = await setup(secretValues)
    expect(await call('plugin:ai-chat:api-key')).toEqual({ set: true })
  })
})
