// The changed-files tree, ported from cclient's `src/renderer/src/chat/fileTree.js`: a flat list
// of changed files as a folder tree like t3code's changed-files panel, shaped as Nuxt UI's
// `UTree` items. Pure: no Vue, Nuxt or Electron imports.
import type { ChangedFile } from './changes'

/** A folder (with `children`) or a file of the tree, with its added and removed lines. */
export interface FileTreeNode {
  /** The row's label: a file's name, or a folder's (`a/b` for merged folders). */
  name: string
  /** The path relative to the linked folder. */
  path: string
  additions: number
  deletions: number
  /** Set on folders. */
  children?: FileTreeNode[]
  /** Folders start open. */
  defaultExpanded?: boolean
  /** A file's icon; folders get the tree's own folder icons. */
  icon?: string
  /** Whether the file is binary: its counts are then zero. */
  binary?: boolean
}

export interface FileTree {
  children: FileTreeNode[]
  totals: { files: number; additions: number; deletions: number }
}

interface Folder {
  name: string
  path: string
  dirs: Map<string, Folder>
  files: FileTreeNode[]
}

/**
 * The tree of `files`: folders first, then files, alphabetically; folders carry the sum of
 * their files' counts, and a folder whose only child is another folder is merged into one
 * "a/b" row.
 */
export function buildFileTree(files: ChangedFile[]): FileTree {
  const root: Folder = { name: '', path: '', dirs: new Map(), files: [] }
  for (const file of files) {
    const parts = file.path.split('/')
    let node = root
    for (const [index, name] of parts.slice(0, -1).entries()) {
      let dir = node.dirs.get(name)
      if (!dir) {
        dir = { name, path: parts.slice(0, index + 1).join('/'), dirs: new Map(), files: [] }
        node.dirs.set(name, dir)
      }
      node = dir
    }
    const binary = file.additions === null
    node.files.push({
      name: parts.at(-1)!,
      path: file.path,
      binary,
      icon: binary ? 'i-lucide-file-box' : 'i-lucide-file-text',
      additions: file.additions ?? 0,
      deletions: file.deletions ?? 0
    })
  }

  const sum = (key: 'additions' | 'deletions') =>
    files.reduce((total, file) => total + (file[key] ?? 0), 0)
  return {
    children: finish(root),
    totals: { files: files.length, additions: sum('additions'), deletions: sum('deletions') }
  }
}

/** A key unique in the tree: a folder's path ends with `/`. */
export const treeKey = (node: FileTreeNode): string =>
  node.children ? `${node.path}/` : node.path

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

function finish(node: Folder): FileTreeNode[] {
  const dirs = [...node.dirs.values()].sort(byName).map((dir): FileTreeNode => {
    let current = dir
    let name = dir.name
    while (current.files.length === 0 && current.dirs.size === 1) {
      current = [...current.dirs.values()][0]!
      name = `${name}/${current.name}`
    }
    const children = finish(current)
    return {
      name,
      path: current.path,
      children,
      defaultExpanded: true,
      additions: children.reduce((total, child) => total + child.additions, 0),
      deletions: children.reduce((total, child) => total + child.deletions, 0)
    }
  })
  return [...dirs, ...node.files.sort(byName)]
}
