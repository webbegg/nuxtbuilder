import { readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import packaging from './packaging'

describe('the packaging hook', () => {
  it("ships the SDK's program for the build machine, as the file the plugin looks for", () => {
    const resources = packaging({ platform: process.platform, arch: process.arch })
    const name = process.platform === 'win32' ? 'claude.exe' : 'claude'
    expect(resources).toEqual([{ from: expect.any(String), to: name }])
    expect(resources[0]!.from.split('\\').join('/')).toMatch(
      new RegExp(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/${name}$`)
    )
    expect(statSync(resources[0]!.from).isFile()).toBe(true)
  })

  it('fails the packaging when the SDK has no program installed for the platform', () => {
    expect(() => packaging({ platform: 'linux', arch: 'no-such-arch' })).toThrow(
      'Plugin "ai-chat" cannot package the Claude Agent SDK program for linux-no-such-arch: ' +
        '@anthropic-ai/claude-agent-sdk-linux-no-such-arch is not installed. ' +
        'Install the app\'s dependencies on that platform (with optional dependencies).'
    )
  })

  it('is the hook package.json points the host packaging preset at', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    expect(manifest.nuxtbuilder).toEqual({ packaging: './src/packaging.ts' })
  })
})
