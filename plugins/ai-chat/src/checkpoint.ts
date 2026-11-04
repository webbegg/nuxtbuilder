// Git checkpoints of a linked folder: a snapshot of its files before and after a turn, the
// files the turn changed and their diffs. Ported from cclient's `src/main/checkpoint.js`.
// Main module only: it runs the `git` program (`git.ts`).
import { copyFile, mkdtemp, rm, stat, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { isObjectId, type ChangedFile, type FilesChangedEvent } from './changes'
import { git } from './git'

/** A diff longer than this is cut, so one diff cannot flood the page. */
export const MAX_DIFF_CHARS = 200_000

function assertObjectIds(...ids: string[]): void {
  if (!ids.every(isObjectId)) throw new Error('Invalid snapshot id.')
}

/**
 * Writes the folder's current files (tracked and untracked, honoring .gitignore) as a git
 * tree, using a throwaway copy of the index so the user's staging area is never touched.
 * Resolves with the tree id, or `null` when the folder is not inside a git repository.
 */
export async function snapshot(cwd: string): Promise<string | null> {
  let indexPath: string
  try {
    indexPath = (await git(cwd, ['rev-parse', '--git-path', 'index'])).trim()
  } catch {
    return null
  }
  const dir = await mkdtemp(join(tmpdir(), 'ai-chat-index-'))
  const env = { GIT_INDEX_FILE: join(dir, 'index') }
  try {
    // Copying the real index keeps git's stat cache, so unchanged files are not re-hashed.
    await copyIndex(isAbsolute(indexPath) ? indexPath : join(cwd, indexPath), env.GIT_INDEX_FILE)
    await git(cwd, ['add', '-A', '--', '.'], { env })
    return (await git(cwd, ['write-tree'], { env })).trim()
  } catch {
    return null
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Copies the index at `from` to `to`, with its time: git re-reads a file whose stat matches its
 * entry only when the file is not older than the index file ("racy git"), so a copy dated now
 * would hide an edit that kept a file's size and time. No index (a new repository) copies nothing.
 */
async function copyIndex(from: string, to: string): Promise<void> {
  try {
    await copyFile(from, to)
    const { atime, mtime } = await stat(from)
    await utimes(to, atime, mtime)
  } catch {
    await rm(to, { force: true })
  }
}

const DIFF_ARGS = [
  '-c',
  'core.quotepath=false',
  'diff',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--no-renames',
  '--relative'
]

/**
 * The files that differ between snapshots `from` and `to`, relative to the folder `cwd`.
 * Binary files have `null` counts.
 */
export async function changedFiles(cwd: string, from: string, to: string): Promise<ChangedFile[]> {
  assertObjectIds(from, to)
  const output = await git(cwd, [...DIFF_ARGS, '--numstat', '-z', from, to, '--', '.'])
  const count = (value: string | undefined) => (value === '-' ? null : Number(value))
  return output
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [additions, deletions, ...path] = line.split('\t')
      return { path: path.join('\t'), additions: count(additions), deletions: count(deletions) }
    })
}

/**
 * The unified diff between snapshots `from` and `to`, of the file at `path` (relative to
 * `cwd`, read literally) or, without one, of the whole folder. Cut at `MAX_DIFF_CHARS`.
 */
export async function fileDiff(cwd: string, from: string, to: string, path?: string): Promise<string> {
  assertObjectIds(from, to)
  const pathspec = path ? [`:(literal)${path}`] : ['.']
  // Git is stopped once the diff is longer than can be shown: a cut output still holds more
  // than `MAX_DIFF_CHARS` characters, whether the limit counts characters or bytes.
  const output = await git(cwd, [...DIFF_ARGS, from, to, '--', ...pathspec], {
    maxBuffer: MAX_DIFF_CHARS * 4 + 4,
    truncate: true
  })
  return output.length > MAX_DIFF_CHARS
    ? `${output.slice(0, MAX_DIFF_CHARS)}\n… (diff truncated)`
    : output
}

/**
 * The `files-changed` event of a turn that ran in `folder`, from its snapshot `before` the
 * turn to one taken now; `undefined` when there was no snapshot (not a git repository), when
 * no file changed, or when git failed: the list is informational and never fails the turn.
 */
export async function turnChanges(
  folder: string,
  before: string | null
): Promise<FilesChangedEvent | undefined> {
  if (!before) return undefined
  try {
    const after = await snapshot(folder)
    if (!after || after === before) return undefined
    const files = await changedFiles(folder, before, after)
    return files.length ? { type: 'files-changed', from: before, to: after, files } : undefined
  } catch {
    return undefined
  }
}
