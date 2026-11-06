import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineDesktopMain } from '@nuxtbuilder/kit/main'
import { PLANNER_CHANNELS, parsePlacements, since, type Placements } from './planner'

// Runs in the Electron main process. The placements live in `placements.json` in the plugin's data
// folder, on this machine only: nothing is written to the calendar. Days already over are dropped
// as they are read; today's placements stay, so a task's planned time counts the whole day.

export interface PlannerMainDeps {
  now: () => number
}

const startOfLocalDay = (at: number) => new Date(at).setHours(0, 0, 0, 0)

export const createPlannerMain = ({ now }: PlannerMainDeps) =>
  defineDesktopMain(({ handle, dataDirectory }) => {
    const file = join(dataDirectory, 'placements.json')
    const current = (placements: Placements) => since(placements, startOfLocalDay(now()))

    async function read(): Promise<Placements> {
      try {
        return current(parsePlacements(JSON.parse(await readFile(file, 'utf8'))))
      } catch {
        // Missing (nothing saved yet) or unreadable: no placements.
        return {}
      }
    }

    // Saves run one after another, each written whole to a temporary file then renamed over the
    // last, so a crash never leaves half a file and the last save sent wins.
    let saving = Promise.resolve()
    function write(placements: Placements): Promise<void> {
      const next = saving.then(async () => {
        await writeFile(`${file}.tmp`, JSON.stringify(placements), { mode: 0o600 })
        await rename(`${file}.tmp`, file)
      })
      saving = next.catch(() => undefined)
      return next
    }

    handle(PLANNER_CHANNELS.placements, () => read())

    // The renderer sends every placement it has; it gets back what was stored, well-formed.
    handle(PLANNER_CHANNELS.save, async (_event, value) => {
      const placements = current(parsePlacements(value))
      await write(placements)
      return placements
    })
  })

export default createPlannerMain({ now: Date.now })
