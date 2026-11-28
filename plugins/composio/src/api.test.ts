import { describe, expect, it, vi } from 'vitest'
import { MAX_RESPONSE_LENGTH, createComposioApi } from './api'

const KEY = `ak_${'K'.repeat(40)}`

const answering = (response: () => Response | Promise<Response>) =>
  vi.fn(async () => response()) as unknown as typeof globalThis.fetch

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('a Composio request that fails', () => {
  it('never repeats the key, even cut short', async () => {
    const api = createComposioApi(answering(() => json({ error: { message: `${'x'.repeat(480)} echo ${KEY}` } }, 400)), KEY)
    const error = (await api.accounts('u').catch((cause: unknown) => cause)) as Error
    expect(error.message).toMatch(/Composio answered 400/)
    expect(error.message).not.toMatch(/KKKKK/)
  })

  it('says the key lacks a permission on 403', async () => {
    const api = createComposioApi(answering(() => json({ error: { message: 'Missing scope tools:read' } }, 403)), KEY)
    await expect(api.tools(['A'])).rejects.toThrow(/lacks a permission this needs: Missing scope tools:read/)
  })

  it('says what status Composio answered when the body is not JSON', async () => {
    const api = createComposioApi(answering(() => new Response('<html>Bad gateway</html>', { status: 502 })), KEY)
    await expect(api.accounts('u')).rejects.toThrow(/Composio answered 502\./)
  })

  it('says Composio could not be reached when the network fails', async () => {
    const api = createComposioApi(
      answering(() => {
        throw new TypeError('fetch failed')
      }),
      KEY
    )
    await expect(api.accounts('u')).rejects.toThrow(/Could not reach Composio/)
  })

  it('refuses an answer too large to pass on', async () => {
    const api = createComposioApi(answering(() => json({ items: ['x'.repeat(MAX_RESPONSE_LENGTH)] })), KEY)
    await expect(api.accounts('u')).rejects.toThrow(/too large/)
  })
})

describe('a session', () => {
  it('is known when Composio answers it, and gone on 404', async () => {
    expect(await createComposioApi(answering(() => json({ session_id: 'trs_1' })), KEY).sessionExists('trs_1')).toBe(true)
    expect(await createComposioApi(answering(() => json({ error: { message: 'gone' } }, 404)), KEY).sessionExists('trs_1')).toBe(false)
    await expect(createComposioApi(answering(() => json({}, 500)), KEY).sessionExists('trs_1')).rejects.toThrow(/500/)
  })
})
