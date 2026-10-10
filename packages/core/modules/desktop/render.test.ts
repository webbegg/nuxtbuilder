import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { DesktopMainContribution } from '@nuxtbuilder/kit'
import { renderChannels, renderChannelTypes, renderMainContributions } from './render'

const notes: DesktopMainContribution = {
  id: 'notes',
  entry: '/plugins/notes/main.ts',
  channels: ['plugin:notes:save', 'plugin:notes:list']
}
const clock: DesktopMainContribution = {
  id: 'clock',
  entry: 'C:\\plugins\\clock\\main.ts',
  channels: ['plugin:clock:now']
}

describe('renderMainContributions', () => {
  it('exports an empty array when there are no plugins', () => {
    const source = renderMainContributions([])
    expect(source).toContain('export default []')
    expect(source).not.toContain('import ')
  })

  it('imports each entry default export and registers it with its id and channels', () => {
    const source = renderMainContributions([notes, clock])
    expect(source).toContain('import register0 from "/plugins/notes/main.ts"')
    // Drive-letter paths are emitted with forward slashes, which Vite resolves on Windows.
    expect(source).toContain('import register1 from "C:/plugins/clock/main.ts"')
    expect(source).toContain(
      '{ id: "notes", channels: ["plugin:notes:save","plugin:notes:list"], register: register0 }'
    )
    expect(source).toContain('{ id: "clock", channels: ["plugin:clock:now"], register: register1 }')
  })

  it('normalizes Windows drive and UNC paths to forward slashes', () => {
    const source = renderMainContributions([
      { id: 'a', entry: 'D:\\apps\\a\\main.ts', channels: [] },
      { id: 'b', entry: '\\\\server\\share\\b\\main.ts', channels: [] }
    ])
    expect(source).toContain('import register0 from "D:/apps/a/main.ts"')
    expect(source).toContain('import register1 from "//server/share/b/main.ts"')
    expect(source).not.toContain('\\\\')
  })

  it('leaves a POSIX path alone, even if it contains a backslash', () => {
    const source = renderMainContributions([
      { id: 'a', entry: '/plugins/we\\ird/main.ts', channels: [] }
    ])
    expect(source).toContain('import register0 from "/plugins/we\\\\ird/main.ts"')
  })

  it('marks the file as generated', () => {
    expect(renderMainContributions([])).toMatch(/^\/\/ GENERATED/)
  })

  it('produces a module that evaluates to the contribution list', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'render-'))
    await writeFile(join(dir, 'main.mjs'), 'export default function register() {}\n')
    const contribution = { id: 'a', entry: join(dir, 'main.mjs'), channels: ['plugin:a:x'] }
    await writeFile(join(dir, 'manifest.mjs'), renderMainContributions([contribution]))
    const manifest = (await import(join(dir, 'manifest.mjs'))).default
    expect(manifest).toHaveLength(1)
    expect(manifest[0]).toMatchObject({ id: 'a', channels: ['plugin:a:x'] })
    expect(typeof manifest[0].register).toBe('function')
  })
})

describe('renderChannels', () => {
  it('exports a frozen empty array when there are no plugins', () => {
    expect(renderChannels([])).toContain('export default Object.freeze([])')
  })

  it('lists every channel in contribution order', () => {
    const source = renderChannels([notes, clock])
    expect(source).toContain(
      'export default Object.freeze(["plugin:notes:save","plugin:notes:list","plugin:clock:now"])'
    )
  })
})

describe('renderChannelTypes', () => {
  it('uses never when there are no channels', () => {
    const source = renderChannelTypes([])
    expect(source).toContain('export type DesktopChannel = never')
    expect(source).toContain('export default channels')
  })

  it('unions every channel', () => {
    const source = renderChannelTypes([notes, clock])
    expect(source).toContain(
      'export type DesktopChannel = "plugin:notes:save" | "plugin:notes:list" | "plugin:clock:now"'
    )
    expect(source).toContain('declare const channels: readonly DesktopChannel[]')
  })
})
