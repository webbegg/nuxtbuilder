import { describe, expect, it, vi } from 'vitest'
import {
  registerMainContribution,
  registerTailwindSource,
  resolveMainContribution
} from './contribution'

const PLUGIN_URL = 'file:///plugins/hello/index.ts'

describe('resolveMainContribution', () => {
  it('builds a contribution from an absolute entry', () => {
    const contribution = resolveMainContribution('hello', {
      entry: '/plugins/hello/main.ts',
      channels: ['plugin:hello:ping']
    })
    expect(contribution).toEqual({
      id: 'hello',
      entry: '/plugins/hello/main.ts',
      channels: ['plugin:hello:ping']
    })
  })

  it('resolves a relative entry against the plugin url', () => {
    expect(
      resolveMainContribution('hello', { entry: './main.ts', channels: [] }, PLUGIN_URL).entry
    ).toBe('/plugins/hello/main.ts')
    expect(
      resolveMainContribution('hello', { entry: 'main.ts', channels: [] }, PLUGIN_URL).entry
    ).toBe('/plugins/hello/main.ts')
  })

  it('rejects a relative entry when no url is available', () => {
    expect(() =>
      resolveMainContribution('hello', { entry: './main.ts', channels: [] })
    ).toThrowError(/"hello".*main\.entry.*meta\.url/)
  })

  it('rejects an empty entry', () => {
    expect(() => resolveMainContribution('hello', { entry: '', channels: [] })).toThrowError(
      /"hello".*main\.entry/
    )
  })

  it('validates the channels against the plugin id', () => {
    expect(() =>
      resolveMainContribution('hello', { entry: '/m.ts', channels: ['plugin:other:ping'] })
    ).toThrowError(/"hello".*"plugin:other:ping"/)
  })

  it('copies the channels so later mutation does not leak in', () => {
    const channels = ['plugin:hello:ping']
    const contribution = resolveMainContribution('hello', { entry: '/m.ts', channels })
    channels.push('plugin:hello:other')
    expect(contribution.channels).toEqual(['plugin:hello:ping'])
  })
})

describe('registerMainContribution', () => {
  it('pushes the contribution when the collector calls the hook', async () => {
    const hook = vi.fn()
    const contribution = { id: 'hello', entry: '/m.ts', channels: ['plugin:hello:ping'] }

    registerMainContribution({ hook }, contribution)

    expect(hook).toHaveBeenCalledTimes(1)
    expect(hook).toHaveBeenCalledWith('desktop:main-contributions', expect.any(Function))
    const list: unknown[] = [{ id: 'earlier' }]
    await hook.mock.calls[0]![1](list)
    expect(list).toEqual([{ id: 'earlier' }, contribution])
  })
})

describe('registerTailwindSource', () => {
  it('pushes the directory onto the desktop:tailwind-sources hook', async () => {
    const hook = vi.fn()
    registerTailwindSource({ hook }, '/plugins/hello')

    expect(hook).toHaveBeenCalledWith('desktop:tailwind-sources', expect.any(Function))
    const sources: string[] = ['/plugins/other']
    await hook.mock.calls[0]![1](sources)
    expect(sources).toEqual(['/plugins/other', '/plugins/hello'])
  })
})
