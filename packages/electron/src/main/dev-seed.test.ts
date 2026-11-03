import { describe, expect, it } from 'vitest'
import { devSeedFor } from './dev-seed'

describe('devSeedFor', () => {
  it('seeds the plugins NUXTBUILDER_DEV_SEED lists in development', () => {
    const seeded = devSeedFor({
      isPackaged: false,
      env: { NUXTBUILDER_DEV_SEED: 'google-calendar, hello' }
    })
    expect(seeded('google-calendar')).toBe(true)
    expect(seeded('hello')).toBe(true)
  })

  it('does not seed a plugin the variable does not list, nor any when it is unset', () => {
    const seeded = devSeedFor({ isPackaged: false, env: { NUXTBUILDER_DEV_SEED: 'hello' } })
    expect(seeded('google-calendar')).toBe(false)
    expect(seeded('hell')).toBe(false)
    expect(devSeedFor({ isPackaged: false, env: {} })('hello')).toBe(false)
    expect(devSeedFor({ isPackaged: false, env: { NUXTBUILDER_DEV_SEED: '' } })('')).toBe(false)
  })

  it('never seeds in a packaged app, whatever the variable lists', () => {
    const seeded = devSeedFor({ isPackaged: true, env: { NUXTBUILDER_DEV_SEED: 'hello' } })
    expect(seeded('hello')).toBe(false)
  })
})
