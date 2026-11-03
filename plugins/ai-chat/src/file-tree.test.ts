// The changed-files tree, ported from cclient's `src/renderer/src/chat/fileTree.test.js`.
import { describe, expect, it } from 'vitest'
import { buildFileTree, treeKey, type FileTreeNode } from './file-tree'

const outline = (nodes: FileTreeNode[], depth = 0): string[] =>
  nodes.flatMap((node) => [
    `${'  '.repeat(depth)}${node.name} +${node.additions}/-${node.deletions}`,
    ...(node.children ? outline(node.children, depth + 1) : [])
  ])

describe('buildFileTree', () => {
  it('builds a sorted tree with folder totals and compacts single-child folders', () => {
    const tree = buildFileTree([
      { path: 'src/layouts/ProjectLayout.astro', additions: 54, deletions: 51 },
      { path: 'scripts/generate-favicons.mjs', additions: 2, deletions: 1 },
      { path: 'src/content/posts/t3/index.en.mdx', additions: 11, deletions: 11 },
      { path: 'src/content/posts/t3/index.pl.mdx', additions: 11, deletions: 11 },
      { path: 'README.md', additions: 1, deletions: 0 }
    ])

    expect(tree.totals).toEqual({ files: 5, additions: 79, deletions: 74 })
    expect(outline(tree.children)).toEqual([
      'scripts +2/-1',
      '  generate-favicons.mjs +2/-1',
      'src +76/-73',
      '  content/posts/t3 +22/-22',
      '    index.en.mdx +11/-11',
      '    index.pl.mdx +11/-11',
      '  layouts +54/-51',
      '    ProjectLayout.astro +54/-51',
      'README.md +1/-0'
    ])
  })

  it('keeps full paths for files and folders and counts binary files as zero lines', () => {
    const tree = buildFileTree([
      { path: 'assets/logo.png', additions: null, deletions: null },
      { path: 'assets/a.txt', additions: 3, deletions: 0 }
    ])

    const [assets] = tree.children
    expect(assets!.path).toBe('assets')
    expect(assets!.children!.map((node) => [node.path, node.binary, node.additions])).toEqual([
      ['assets/a.txt', false, 3],
      ['assets/logo.png', true, 0]
    ])
    expect(tree.totals).toEqual({ files: 2, additions: 3, deletions: 0 })
  })

  it('opens every folder and gives files a file icon, binary ones their own', () => {
    const tree = buildFileTree([
      { path: 'src/a.ts', additions: 1, deletions: 0 },
      { path: 'src/logo.png', additions: null, deletions: null }
    ])

    const [src] = tree.children
    expect(src).toMatchObject({ defaultExpanded: true })
    expect(src!.icon).toBeUndefined()
    expect(src!.children!.map((node) => node.icon)).toEqual(['i-lucide-file-text', 'i-lucide-file-box'])
  })
})

describe('treeKey', () => {
  it('tells a folder from a file of the same path, and files of the same name apart', () => {
    const tree = buildFileTree([
      { path: 'a/index.ts', additions: 1, deletions: 0 },
      { path: 'b/index.ts', additions: 1, deletions: 0 },
      { path: 'b/c/x.ts', additions: 1, deletions: 0 }
    ])
    const keys = (nodes: FileTreeNode[]): string[] =>
      nodes.flatMap((node) => [treeKey(node), ...(node.children ? keys(node.children) : [])])

    expect(keys(tree.children)).toEqual(['a/', 'a/index.ts', 'b/', 'b/c/', 'b/c/x.ts', 'b/index.ts'])
  })
})
