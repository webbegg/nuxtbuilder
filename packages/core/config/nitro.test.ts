import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { desktopNitroConfig } from './nitro'

const cwd = process.cwd()

afterEach(() => {
  process.chdir(cwd)
})

describe('desktopNitroConfig', () => {
  it('leaves Nitro alone unless NUXT_DESKTOP=1', () => {
    expect(desktopNitroConfig({})).toEqual({})
    expect(desktopNitroConfig({ NUXT_DESKTOP: '0' })).toEqual({})
    expect(desktopNitroConfig({ NUXT_DESKTOP: 'true' })).toEqual({})
  })

  it('selects the electron preset when NUXT_DESKTOP=1', () => {
    const { preset } = desktopNitroConfig({ NUXT_DESKTOP: '1' })
    expect(typeof preset).toBe('string')
  })

  it('resolves the preset next to the layer, independent of the working directory', () => {
    process.chdir(tmpdir())
    const { preset } = desktopNitroConfig({ NUXT_DESKTOP: '1' })
    expect(isAbsolute(preset!)).toBe(true)
    expect(existsSync(join(preset!, 'nitro.config.ts'))).toBe(true)
  })
})
