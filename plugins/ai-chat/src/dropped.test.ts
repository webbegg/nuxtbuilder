// Ported from cclient's `main/dropped.test.js`; unlike cclient, paths outside the folder are
// refused instead of referenced by their absolute path.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { describeDropped } from './dropped'

let scratch: string
let folder: string

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'ai-chat-dropped-test-'))
  folder = join(scratch, 'project')
  mkdirSync(join(folder, 'docs', 'guides'), { recursive: true })
  writeFileSync(join(folder, 'docs', 'guides', 'setup notes.md'), '')
  writeFileSync(join(scratch, 'outside.txt'), '')
})

afterEach(() => rmSync(scratch, { recursive: true, force: true }))

describe('describeDropped', () => {
  it('turns paths in the folder into references relative to it', async () => {
    expect(
      await describeDropped(
        [join(folder, 'docs', 'guides'), join(folder, 'docs', 'guides', 'setup notes.md'), folder],
        folder
      )
    ).toEqual({
      entries: [
        { path: 'docs/guides', kind: 'directory' },
        { path: 'docs/guides/setup notes.md', kind: 'file' },
        { path: '.', kind: 'directory' }
      ],
      refused: []
    })
  })

  it('refuses paths outside the folder', async () => {
    const outside = join(scratch, 'outside.txt')
    expect(
      await describeDropped([outside, scratch, join(folder, '..', 'outside.txt')], folder)
    ).toEqual({
      entries: [],
      refused: [outside, scratch, join(folder, '..', 'outside.txt')]
    })
  })

  it('refuses a link in the folder that points out of it', async () => {
    symlinkSync(join(scratch, 'outside.txt'), join(folder, 'link.txt'))
    expect(await describeDropped([join(folder, 'link.txt')], folder)).toEqual({
      entries: [],
      refused: [join(folder, 'link.txt')]
    })
  })

  it('skips paths that are missing, relative or not strings', async () => {
    expect(
      await describeDropped([join(folder, 'missing.txt'), 'docs/guides', 42, null], folder)
    ).toEqual({ entries: [], refused: [] })
  })

  it('refuses a path outside the folder alike whether it exists or not, without reading it', async () => {
    const missing = join(scratch, 'missing.txt')
    const outside = join(scratch, 'outside.txt')
    expect(await describeDropped([missing, outside, join(folder, '..', 'gone')], folder)).toEqual({
      entries: [],
      refused: [missing, outside, join(folder, '..', 'gone')]
    })
  })

  it('accepts the files of a folder linked through a link to it', async () => {
    const alias = join(scratch, 'alias')
    symlinkSync(folder, alias)
    const real = join(realpathSync(folder), 'docs')
    expect(await describeDropped([real, join(alias, 'docs')], alias)).toEqual({
      entries: [
        { path: 'docs', kind: 'directory' },
        { path: 'docs', kind: 'directory' }
      ],
      refused: []
    })
  })

  it('keeps a name that starts with ".." relative', async () => {
    writeFileSync(join(folder, '..notes'), '')
    expect(await describeDropped([join(folder, '..notes')], folder)).toEqual({
      entries: [{ path: '..notes', kind: 'file' }],
      refused: []
    })
  })
})
