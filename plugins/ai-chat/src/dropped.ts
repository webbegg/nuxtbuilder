// Files and folders dropped into a linked chat's prompt, in the main process: those in the
// chat's folder become @ references relative to it; any other is refused. Ported from cclient's
// `main/dropped.js`, which referenced paths outside the folder by their absolute path.
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { DroppedEntries, MentionEntry } from './mentions'

/** Whether `path`, relative to a folder, stays in it. */
const staysInside = (path: string) =>
  path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)

/**
 * Describes the absolute `paths` dropped into a chat linked to `folder`. A path whose text is
 * not in the folder (or in the folder its links resolve to) is refused before the disk is
 * read, so the answer never tells whether it exists. Links are then resolved, so a link in the
 * folder that points out of it is refused. Paths that are not absolute strings, and paths in
 * the folder that don't exist, are skipped.
 */
export async function describeDropped(paths: unknown, folder: string): Promise<DroppedEntries> {
  const root = await realpath(folder)
  const named = resolve(folder)
  const dropped: DroppedEntries = { entries: [], refused: [] }
  for (const path of Array.isArray(paths) ? paths : []) {
    if (typeof path !== 'string' || !isAbsolute(path)) continue
    const text = resolve(path)
    if (!staysInside(relative(named, text)) && !staysInside(relative(root, text))) {
      dropped.refused.push(path)
      continue
    }
    let real: string
    let kind: MentionEntry['kind']
    try {
      real = await realpath(path)
      kind = (await stat(real)).isDirectory() ? 'directory' : 'file'
    } catch {
      continue
    }
    const inside = relative(root, real)
    if (!staysInside(inside)) dropped.refused.push(path)
    else dropped.entries.push({ path: inside.split(sep).join('/') || '.', kind })
  }
  return dropped
}
