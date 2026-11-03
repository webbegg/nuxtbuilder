// Ported from cclient's renderer `chat/mentions.test.js`.
import { describe, expect, it } from 'vitest'
import { findMention, insertMention, insertReferences, type MentionEntry } from './mentions'

describe('findMention', () => {
  it('finds the @ word at the caret', () => {
    expect(findMention('look at @src/ma', 15)).toEqual({ start: 8, query: 'src/ma' })
    expect(findMention('@', 1)).toEqual({ start: 0, query: '' })
    expect(findMention('line one\n@rea now', 13)).toEqual({ start: 9, query: 'rea' })
  })

  it('ignores @ inside words, after whitespace past the caret word, or without one', () => {
    expect(findMention('mail me@example.com', 19)).toBeNull()
    expect(findMention('@src done', 9)).toBeNull()
    expect(findMention('plain text', 5)).toBeNull()
  })
})

describe('insertMention', () => {
  it('replaces the @query with the path and a trailing space, moving the caret after it', () => {
    expect(
      insertMention('see @cla please', { start: 4, query: 'cla' }, 8, {
        path: 'src/main/claude.js',
        kind: 'file'
      })
    ).toEqual({ text: 'see @src/main/claude.js  please', caret: 24 })
  })

  it('marks folders with a trailing slash and quotes paths with spaces', () => {
    expect(
      insertMention('@do', { start: 0, query: 'do' }, 3, { path: 'docs', kind: 'directory' })
    ).toEqual({ text: '@docs/ ', caret: 7 })
    expect(
      insertMention('@new', { start: 0, query: 'new' }, 4, { path: 'src/new file.js', kind: 'file' })
    ).toEqual({ text: '@"src/new file.js" ', caret: 19 })
  })
})

describe('insertReferences', () => {
  it('inserts dropped references at the caret, separated from the text around them', () => {
    const entries: MentionEntry[] = [
      { path: 'docs/guides', kind: 'directory' },
      { path: 'setup notes.md', kind: 'file' },
      { path: 'src/a.txt', kind: 'file' }
    ]
    expect(insertReferences('look at', 7, entries)).toEqual({
      text: 'look at @docs/guides/ @"setup notes.md" @src/a.txt ',
      caret: 51
    })
    expect(insertReferences('see  please', 4, [entries[2]!])).toEqual({
      text: 'see @src/a.txt  please',
      caret: 15
    })
    expect(insertReferences('', 0, [entries[0]!])).toEqual({ text: '@docs/guides/ ', caret: 14 })
  })
})
