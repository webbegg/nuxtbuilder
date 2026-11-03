// The files and folders a linked chat's @ menu offers, in the main process: listed from the
// chat's folder (what git would track, or a plain walk outside git), ranked by how well they
// match what follows the @. Ported from cclient's `main/entries.js`. The query only filters the
// listing: it never names a path to read, so it cannot reach outside the folder.
import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { MentionEntry } from './mentions'

/** The most files a folder's listing holds. */
export const MAX_ENTRIES = 25_000

/** How long a folder's listing is reused, so typing after @ doesn't list it on each key. */
const CACHE_MS = 5_000

const SKIPPED_FOLDERS = new Set(['.git', 'node_modules'])

/** Git's variables that would point it at another repository than the folder's own. */
const GIT_LOCATION_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_CEILING_DIRECTORIES']

/** Runs git in `cwd` without a shell, resolving with its output. */
function git(cwd: string, args: string[]): Promise<string> {
  const env = { ...process.env }
  for (const name of GIT_LOCATION_VARIABLES) delete env[name]
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      { cwd, env, maxBuffer: 64 * 1024 * 1024, timeout: 30_000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    )
  })
}

/** Files git would track (tracked plus untracked, minus ignored), or a plain walk outside git. */
async function listFiles(folder: string, maxEntries: number): Promise<string[]> {
  try {
    await git(folder, ['rev-parse', '--is-inside-work-tree'])
  } catch {
    return walk(folder, maxEntries)
  }
  // Run in the folder, git lists only the files in and below it.
  const output = await git(folder, ['ls-files', '-co', '--exclude-standard', '-z'])
  return [...new Set(output.split('\0').filter(Boolean))].slice(0, maxEntries)
}

/** The files below `root`, breadth first. Links are skipped: they may point out of the folder. */
async function walk(root: string, maxEntries: number): Promise<string[]> {
  const files: string[] = []
  const pending = ['']
  while (pending.length > 0 && files.length < maxEntries) {
    const folder = pending.shift()!
    const items = await readdir(join(root, folder), { withFileTypes: true }).catch(() => [])
    for (const item of items) {
      const path = folder ? `${folder}/${item.name}` : item.name
      if (item.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(item.name)) pending.push(path)
      } else if (item.isFile() && files.length < maxEntries) files.push(path)
    }
  }
  return files
}

const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Every file and folder of `folder`, as paths relative to it: folders first. */
export async function listEntries(
  folder: string,
  { maxEntries = MAX_ENTRIES }: { maxEntries?: number } = {}
): Promise<MentionEntry[]> {
  const files = await listFiles(folder, maxEntries)
  const folders = new Set<string>()
  for (const file of files) {
    const parts = file.split('/')
    for (let depth = 1; depth < parts.length; depth++) folders.add(parts.slice(0, depth).join('/'))
  }
  return [
    ...[...folders].sort(byPath).map(path => ({ path, kind: 'directory' as const })),
    ...files.sort(byPath).map(path => ({ path, kind: 'file' as const }))
  ]
}

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0
  for (const char of haystack) if (char === needle[index]) index++
  return index === needle.length
}

/**
 * Lower is better: the name starts with the query, the name contains it, the path contains it,
 * then the query's characters appear in order anywhere in the path; -1 for no match.
 */
function tier(entry: MentionEntry, query: string): number {
  const path = entry.path.toLowerCase()
  const name = path.slice(path.lastIndexOf('/') + 1)
  if (name.startsWith(query)) return 0
  if (name.includes(query)) return 1
  if (path.includes(query)) return 2
  if (isSubsequence(query, path)) return 3
  return -1
}

const depth = (path: string) => path.split('/').length
const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/**
 * The `limit` entries that match `query` best; for an empty query, the shallowest entries,
 * folders first.
 */
export function rankEntries(entries: MentionEntry[], query: string, limit: number): MentionEntry[] {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    const kind = (entry: MentionEntry) => (entry.kind === 'directory' ? 0 : 1)
    return [...entries]
      .sort(
        (a, b) => depth(a.path) - depth(b.path) || kind(a) - kind(b) || a.path.localeCompare(b.path)
      )
      .slice(0, limit)
  }
  return entries
    .map(entry => ({ entry, tier: tier(entry, needle) }))
    .filter(match => match.tier >= 0)
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        baseName(a.entry.path).length - baseName(b.entry.path).length ||
        a.entry.path.length - b.entry.path.length ||
        a.entry.path.localeCompare(b.entry.path)
    )
    .slice(0, limit)
    .map(match => match.entry)
}

export interface EntriesSearchOptions {
  /** The clock of the cache; `Date.now` unless given. */
  now?: () => number
  /** The most files a listing holds; `MAX_ENTRIES` unless given. */
  maxEntries?: number
}

/**
 * The @ menu's search: ranks a folder's entries against a query, reusing the folder's listing
 * for a few seconds. One folder is cached at a time.
 */
export function createEntriesSearch({ now = Date.now, maxEntries }: EntriesSearchOptions = {}) {
  let cache: { folder: string; at: number; entries: Promise<MentionEntry[]> } | undefined

  return {
    async search(folder: string, query: string, limit = 50): Promise<MentionEntry[]> {
      if (cache?.folder !== folder || now() - cache.at > CACHE_MS) {
        cache = { folder, at: now(), entries: listEntries(folder, { maxEntries }) }
      }
      try {
        return rankEntries(await cache.entries, query, limit)
      } catch {
        cache = undefined
        return []
      }
    }
  }
}
