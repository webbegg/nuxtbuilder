import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { errorMessage } from '@nuxtbuilder/kit/shared'
import { defineDesktopMain } from '@nuxtbuilder/kit/main'
import { isItemKey } from './inbox'
import {
  ASSISTANT_CHANNELS,
  discard,
  isSnoozePreset,
  parseTriage,
  prune,
  restore,
  snooze,
  type Triage,
  type TriagedItem
} from './triage'

// Runs in the Electron main process. What the user snoozed or discarded lives in `triage.json` in
// the plugin's data folder, on this machine only: GitHub and Jira are never written to. Entries
// whose item is long quiet are dropped as they are read. A missing file is nothing triaged; a file
// that is not JSON is kept aside as `triage.json.corrupt-<time>` before starting from nothing; a
// file that cannot be read at all fails the call, so nothing is ever written over what is there.

export interface AssistantMainDeps {
  now: () => number
}

const errorCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : undefined

const invalid = (what: string): never => {
  throw new Error(`Invalid ${what}.`)
}

/** `{ key, updatedAt }` as the renderer sends it for an item; throws when malformed. */
function triagedItem(value: unknown): TriagedItem {
  if (typeof value !== 'object' || value === null) return invalid('item')
  const { key, updatedAt } = value as Record<string, unknown>
  if (!isItemKey(key)) return invalid('item key')
  if (typeof updatedAt !== 'string' || Number.isNaN(Date.parse(updatedAt))) return invalid('update time')
  return { key, updatedAt }
}

export const createAssistantMain = ({ now }: AssistantMainDeps) =>
  defineDesktopMain(({ handle, dataDirectory }) => {
    const file = join(dataDirectory, 'triage.json')

    async function read(): Promise<Triage> {
      let contents: string
      try {
        contents = await readFile(file, 'utf8')
      } catch (error) {
        // Missing: nothing triaged yet. Anything else (permissions, disk) must not read as empty,
        // or the next change would overwrite what the user triaged.
        if (errorCode(error) === 'ENOENT') return {}
        throw new Error(`The snoozed and discarded items could not be read (${errorCode(error) ?? errorMessage(error)}). Nothing was changed.`, { cause: error })
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(contents)
      } catch {
        parsed = undefined
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        await keepAside()
        return {}
      }
      return prune(parseTriage(parsed), now())
    }

    /** Renames the corrupt file, so the next save does not erase it. */
    async function keepAside(): Promise<void> {
      try {
        await rename(file, `${file}.corrupt-${now()}`)
      } catch (error) {
        // Already moved by a read at the same time.
        if (errorCode(error) !== 'ENOENT') throw error
      }
    }

    // Changes run one after another, each reading what the last wrote and saving it whole to a
    // temporary file then renaming it over the last, so none is lost and a crash never leaves
    // half a file.
    let changing: Promise<unknown> = Promise.resolve()
    function change(update: (triage: Triage) => Triage): Promise<Triage> {
      const next = changing.then(async () => {
        const triage = prune(update(await read()), now())
        try {
          await writeFile(`${file}.tmp`, JSON.stringify(triage), { mode: 0o600 })
          await rename(`${file}.tmp`, file)
        } catch (error) {
          await rm(`${file}.tmp`, { force: true }).catch(() => undefined)
          throw error
        }
        return triage
      })
      changing = next.catch(() => undefined)
      return next
    }

    handle(ASSISTANT_CHANNELS.triage, async () => {
      await changing
      return read()
    })

    handle(ASSISTANT_CHANNELS.snooze, async (_event, value) => {
      const item = triagedItem(value)
      const { preset } = value as { preset?: unknown }
      if (!isSnoozePreset(preset)) return invalid('snooze preset')
      return change((triage) => snooze(triage, item, preset, now()))
    })

    handle(ASSISTANT_CHANNELS.discard, async (_event, value) => {
      const item = triagedItem(value)
      return change((triage) => discard(triage, item, now()))
    })

    handle(ASSISTANT_CHANNELS.restore, async (_event, key) => {
      if (!isItemKey(key)) return invalid('item key')
      return change((triage) => restore(triage, key))
    })
  })

export default createAssistantMain({ now: Date.now })
