import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Nuxt } from 'nuxt/schema'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'

const { default: assistant } = await import('./module')
const { default: register } = await import('./main')

const hook = vi.fn()
let nuxt: Nuxt

beforeEach(() => {
  hook.mockReset()
  nuxt = { options: {}, hook } as unknown as Nuxt
})

const hookCall = (name: string) => hook.mock.calls.find(([hookName]) => hookName === name)!

describe('assistant plugin module', () => {
  it('is named after its id', async () => {
    expect(await assistant.getMeta?.()).toMatchObject({ name: '@nuxtbuilder/plugin-assistant' })
  })

  it('contributes its main module with exactly the channels it handles', async () => {
    await assistant({}, nuxt)
    const list: Array<{ id: string; entry: string; channels: string[] }> = []
    await hookCall('desktop:main-contributions')[1](list)
    const ctx = fakeDesktopMainContext()
    await register(ctx)

    expect(list[0]!.id).toBe('assistant')
    expect(list[0]!.entry).toBe(fileURLToPath(new URL('./main.ts', import.meta.url)))
    expect([...list[0]!.channels].sort()).toEqual([...ctx.handlers.keys()].sort())
  })
})
