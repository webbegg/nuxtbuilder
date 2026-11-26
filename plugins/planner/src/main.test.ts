import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fakeDesktopMainContext } from '@nuxtbuilder/kit/testing'
import { createPlannerMain } from './main'
import { HOUR, PLANNER_CHANNELS, place, spotKey, type Placements, type PlannerTask } from './planner'

const EVENT = { senderFrame: { url: 'http://127.0.0.1:3000/' } }

const today = new Date(2026, 10, 6).getTime()
const yesterday = new Date(2026, 10, 5).getTime()
const NOW = today + 10 * HOUR

const task: PlannerTask = { id: 'jira:ABC-1', source: 'jira', label: 'ABC-1', title: 'Fix the login' }
const spotToday = { start: today + 11 * HOUR, end: today + 12 * HOUR }
const spotYesterday = { start: yesterday + 9 * HOUR, end: yesterday + 10 * HOUR }
const earlierToday = { start: today + 9 * HOUR, end: today + 9.5 * HOUR }

let dataDirectory: string
beforeEach(async () => {
  dataDirectory = await mkdtemp(join(tmpdir(), 'planner-main-'))
})
afterEach(async () => {
  await rm(dataDirectory, { recursive: true, force: true })
})

async function start() {
  const ctx = fakeDesktopMainContext({ dataDirectory })
  await createPlannerMain({ now: () => NOW })(ctx)
  const call = (channel: string, ...args: unknown[]) => ctx.handlers.get(channel)!(EVENT, ...args)
  return { ctx, call }
}

const file = () => join(dataDirectory, 'placements.json')

describe('planner main module', () => {
  it('handles its two channels and nothing else, with no pushes or hooks', async () => {
    const { ctx } = await start()
    expect([...ctx.handlers.keys()].sort()).toEqual(Object.values(PLANNER_CHANNELS).sort())
    expect(ctx.pushed).toEqual([])
    expect(ctx.hooks).toEqual({ start: [], stop: [], resume: [], clockChange: [] })
  })

  it('has no placements before anything was saved', async () => {
    const { call } = await start()
    expect(await call(PLANNER_CHANNELS.placements)).toEqual({})
  })

  it('saves the placements to placements.json in its data folder, across restarts', async () => {
    const placements = place({}, spotToday, task, 0.5)
    const first = await start()
    expect(await first.call(PLANNER_CHANNELS.save, placements)).toEqual(placements)
    expect(JSON.parse(await readFile(file(), 'utf8'))).toEqual(placements)
    expect(await readdir(dataDirectory)).toEqual(['placements.json'])

    const second = await start()
    expect(await second.call(PLANNER_CHANNELS.placements)).toEqual(placements)
  })

  it('keeps today\'s placements, earlier ones included, and drops the days already over', async () => {
    const placements: Placements = place(place(place({}, spotToday, task, 0.5), spotYesterday, task, 0.5), earlierToday, task, 0.5)
    await writeFile(file(), JSON.stringify(placements))
    const { call } = await start()
    const kept = await call(PLANNER_CHANNELS.placements) as Placements
    expect(Object.keys(kept).sort()).toEqual([spotKey(spotToday), spotKey(earlierToday)].sort())
    expect(Object.keys(await call(PLANNER_CHANNELS.save, placements) as Placements).sort()).toEqual(Object.keys(kept).sort())
  })

  it('stores only well-formed placements it receives, and answers with what it stored', async () => {
    const { call } = await start()
    const sent = { x: { ...spotToday, tasks: [task, task, { id: 3 }] }, y: 'nope' }
    const stored = { [spotKey(spotToday)]: { ...spotToday, tasks: [task] } }
    expect(await call(PLANNER_CHANNELS.save, sent)).toEqual(stored)
    expect(await call(PLANNER_CHANNELS.save, 'garbage')).toEqual({})
    expect(await call(PLANNER_CHANNELS.placements)).toEqual({})
  })

  it('reads an unreadable file as no placements', async () => {
    await writeFile(file(), '{ not json')
    const { call } = await start()
    expect(await call(PLANNER_CHANNELS.placements)).toEqual({})
  })

  it('keeps the last of several saves sent at once', async () => {
    const { call } = await start()
    const other = { ...task, id: 'jira:ABC-2', label: 'ABC-2' }
    const saves = [place({}, spotToday, task, 0.5), place({}, spotToday, other, 0.5), {}]
    await Promise.all(saves.map((placements) => call(PLANNER_CHANNELS.save, placements)))
    expect(await call(PLANNER_CHANNELS.placements)).toEqual({})
    expect(await readdir(dataDirectory)).toEqual(['placements.json'])
  })
})

describe('planner actions for the assistant', () => {
  it("lists the day's plan, earliest spot first, with readable times, read-only", async () => {
    const later = { start: today + 15 * HOUR, end: today + 16 * HOUR }
    let placements: Placements = place({}, later, task, 0)
    placements = place(placements, spotToday, task, 0)
    await writeFile(file(), JSON.stringify(placements))
    const { ctx } = await start()

    expect([...ctx.actions.values()].map(({ name, readOnly }) => [name, readOnly])).toEqual([['plan', true]])
    expect(await ctx.runAction('plan', {})).toEqual([
      {
        start: new Date(spotToday.start).toISOString(),
        end: new Date(spotToday.end).toISOString(),
        tasks: [{ source: 'jira', label: 'ABC-1', title: 'Fix the login' }]
      },
      {
        start: new Date(later.start).toISOString(),
        end: new Date(later.end).toISOString(),
        tasks: [{ source: 'jira', label: 'ABC-1', title: 'Fix the login' }]
      }
    ])
  })
})
