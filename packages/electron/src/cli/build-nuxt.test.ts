import { describe, expect, it, vi } from 'vitest'
import { nuxtBuildCommand, runBuildNuxt } from './build-nuxt.mts'

describe('nuxtBuildCommand', () => {
  it('runs `nuxt build` with the electron preset enabled', () => {
    const { command, args, options } = nuxtBuildCommand({ platform: 'linux', env: { A: 'b' } })
    expect([command, ...args]).toEqual(['nuxt', 'build'])
    expect(options.env).toEqual({ A: 'b', NUXT_DESKTOP: '1' })
    expect(options.stdio).toBe('inherit')
  })

  it('overrides an inherited NUXT_DESKTOP so the preset is never skipped', () => {
    const { options } = nuxtBuildCommand({ platform: 'linux', env: { NUXT_DESKTOP: '0' } })
    expect(options.env.NUXT_DESKTOP).toBe('1')
  })

  it('needs a shell on Windows, where nuxt is a .cmd shim, and nowhere else', () => {
    expect(nuxtBuildCommand({ platform: 'win32', env: {} }).options.shell).toBe(true)
    expect(nuxtBuildCommand({ platform: 'linux', env: {} }).options.shell).toBe(false)
    expect(nuxtBuildCommand({ platform: 'darwin', env: {} }).options.shell).toBe(false)
  })
})

describe('runBuildNuxt', () => {
  const silent = { error: () => {} }

  it('spawns the command and returns its exit status', () => {
    const spawn = vi.fn(() => ({ status: 0 }))
    expect(runBuildNuxt({ spawn, platform: 'linux', env: {}, log: silent })).toBe(0)
    expect(spawn).toHaveBeenCalledWith(
      'nuxt',
      ['build'],
      expect.objectContaining({ stdio: 'inherit', env: { NUXT_DESKTOP: '1' } })
    )
  })

  it('passes a failing build exit status through', () => {
    const spawn = (): { status: number | null } => ({ status: 3 })
    expect(runBuildNuxt({ spawn, platform: 'linux', env: {}, log: silent })).toBe(3)
  })

  it('fails with a hint when nuxt cannot be started', () => {
    const log = { error: vi.fn() }
    const spawn = (): { status: null; error: Error } => ({
      status: null,
      error: new Error('spawn nuxt ENOENT')
    })
    expect(runBuildNuxt({ spawn, platform: 'linux', env: {}, log })).toBe(1)
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining('package script'))
  })

  it('fails when the build was killed by a signal', () => {
    const spawn = (): { status: null } => ({ status: null })
    expect(runBuildNuxt({ spawn, platform: 'linux', env: {}, log: silent })).toBe(1)
  })
})
