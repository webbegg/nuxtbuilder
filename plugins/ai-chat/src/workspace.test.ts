// What the chat page shows of a linked chat's git workspace. `filterBranches` is ported from
// cclient's `src/renderer/src/chat/branches.test.js`.
import { describe, expect, it } from 'vitest'
import { branchModeItems, filterBranches, type Branch } from './workspace'

const branches: Branch[] = [
  { name: 'main', remote: false },
  { name: 'feat/composer', remote: false },
  { name: 'origin/feat/composer', remote: true },
  { name: 'origin/release', remote: true }
]

describe('filterBranches', () => {
  it('shows every branch and no create option for an empty search', () => {
    expect(filterBranches(branches, '  ')).toEqual({ matches: branches, create: null })
  })

  it('filters case-insensitively and offers to create a name nobody has', () => {
    expect(filterBranches(branches, 'Comp')).toEqual({
      matches: [branches[1], branches[2]],
      create: 'Comp'
    })
  })

  it('does not offer to create a branch that already exists locally', () => {
    expect(filterBranches(branches, 'main')).toEqual({ matches: [branches[0]], create: null })
  })

  it('offers to create a local branch named like a remote one', () => {
    expect(filterBranches(branches, 'origin/release').create).toBe('origin/release')
  })
})

describe('branchModeItems', () => {
  it('lists working in the checkout first, then in a worktree of its own', () => {
    expect(branchModeItems()).toEqual([
      { value: 'local', label: 'Current checkout', icon: 'i-lucide-folder-git-2' },
      { value: 'worktree', label: 'New worktree', icon: 'i-lucide-git-fork' }
    ])
  })
})
