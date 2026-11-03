// The lines of a unified diff as the diff view shows them, ported from cclient's
// `DiffView.vue`. Pure: no Vue, Nuxt or Electron imports.

/** What a diff line is: a file header, a hunk header, an added, removed or unchanged line. */
export type DiffLineKind = 'meta' | 'hunk' | 'add' | 'del' | 'context'

export interface DiffLine {
  text: string
  kind: DiffLineKind
}

const HEADER = /^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity|rename |Binary )/

function lineKind(line: string): DiffLineKind {
  if (HEADER.test(line)) return 'meta'
  if (line.startsWith('@@')) return 'hunk'
  if (line.startsWith('+')) return 'add'
  if (line.startsWith('-')) return 'del'
  return 'context'
}

/** The lines of the unified diff `text`, each with its kind; none for an empty diff. */
export function diffLines(text: string): DiffLine[] {
  if (text === '') return []
  return text
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => ({ text: line, kind: lineKind(line) }))
}
