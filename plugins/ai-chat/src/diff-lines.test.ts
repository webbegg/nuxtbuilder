// The diff view's lines, ported from cclient's `DiffView.vue`.
import { describe, expect, it } from 'vitest'
import { diffLines } from './diff-lines'

describe('diffLines', () => {
  it('tells header, hunk, added, removed and context lines apart', () => {
    const diff = [
      'diff --git a/a.txt b/a.txt',
      'index 814f4a4..6e1f0b6 100644',
      '--- a/a.txt',
      '+++ b/a.txt',
      '@@ -1,2 +1,3 @@',
      ' one',
      '-two',
      '+TWO',
      '+three',
      ''
    ].join('\n')

    expect(diffLines(diff)).toEqual([
      { text: 'diff --git a/a.txt b/a.txt', kind: 'meta' },
      { text: 'index 814f4a4..6e1f0b6 100644', kind: 'meta' },
      { text: '--- a/a.txt', kind: 'meta' },
      { text: '+++ b/a.txt', kind: 'meta' },
      { text: '@@ -1,2 +1,3 @@', kind: 'hunk' },
      { text: ' one', kind: 'context' },
      { text: '-two', kind: 'del' },
      { text: '+TWO', kind: 'add' },
      { text: '+three', kind: 'add' }
    ])
  })

  it('marks new, deleted and binary files as header lines', () => {
    expect(
      diffLines('new file mode 100644\ndeleted file mode 100644\nBinary files a/x and b/x differ')
        .map(({ kind }) => kind)
    ).toEqual(['meta', 'meta', 'meta'])
  })

  it('has no lines for an empty diff', () => {
    expect(diffLines('')).toEqual([])
  })
})
