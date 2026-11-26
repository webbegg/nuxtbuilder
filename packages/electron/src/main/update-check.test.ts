import { describe, expect, it, vi } from 'vitest'
import { fakeClock } from '@nuxtbuilder/kit/testing'
import {
  compareVersions,
  createUpdateChecker,
  createUpdateHandlers,
  type LatestRelease,
  type UpdateState
} from './update-check'

const REPO = 'acme/notes'
const HOUR = 60 * 60 * 1000

/** A checker of `REPO` at version 1.2.0 whose GitHub answers with `answers`, in order. */
function setup(...answers: Array<LatestRelease | Error>): {
  checker: ReturnType<typeof createUpdateChecker>
  clock: ReturnType<typeof fakeClock>
  states: UpdateState[]
  fetchLatest: ReturnType<typeof vi.fn>
  log: { error: ReturnType<typeof vi.fn> }
} {
  const clock = fakeClock(Date.UTC(2026, 10, 26))
  const states: UpdateState[] = []
  const fetchLatest = vi.fn(async () => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!
    if (answer instanceof Error) throw answer
    return answer
  })
  const log = { error: vi.fn() }
  const checker = createUpdateChecker({
    repo: REPO,
    currentVersion: '1.2.0',
    fetchLatest,
    timers: clock.timers,
    now: clock.now,
    onChange: (state) => void states.push(state),
    log
  })
  return { checker, clock, states, fetchLatest, log }
}

const release = (tag: string): LatestRelease => ({ status: 200, body: { tag_name: tag } })

describe('compareVersions', () => {
  it('orders versions by their numbers, a "v" prefix aside', () => {
    expect(compareVersions('1.2.0', '1.10.0')).toBeLessThan(0)
    expect(compareVersions('v2.0.0', '1.99.99')).toBeGreaterThan(0)
    expect(compareVersions('1.2.0', 'v1.2.0')).toBe(0)
  })

  it('puts a pre-release before its release', () => {
    expect(compareVersions('1.3.0-beta.1', '1.3.0')).toBeLessThan(0)
    expect(compareVersions('1.3.0-beta.1', '1.2.0')).toBeGreaterThan(0)
  })

  it('orders pre-releases by their numbers', () => {
    expect(compareVersions('1.0.0-rc.10', '1.0.0-rc.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0-alpha.2', '1.0.0-beta.1')).toBeLessThan(0)
  })
})

describe('createUpdateChecker', () => {
  it('has checked nothing before it starts', () => {
    const { checker, fetchLatest } = setup(release('v1.3.0'))
    expect(checker.state()).toEqual({ status: 'idle' })
    expect(fetchLatest).not.toHaveBeenCalled()
  })

  it('tells of a newer published release, with the page to get it', async () => {
    const { checker, states, fetchLatest } = setup(release('v1.3.0'))
    await checker.check()

    expect(fetchLatest).toHaveBeenCalledWith(REPO)
    expect(states.map((state) => state.status)).toEqual(['checking', 'available'])
    expect(checker.state()).toEqual({
      status: 'available',
      version: '1.3.0',
      checkedAt: Date.UTC(2026, 10, 26)
    })
    expect(checker.releasePage()).toBe('https://github.com/acme/notes/releases/tag/v1.3.0')
  })

  it('is up to date at the same version, an older one, or when the repository has no release', async () => {
    for (const answer of [release('v1.2.0'), release('1.1.9'), { status: 404, body: {} }]) {
      const { checker } = setup(answer)
      await checker.check()
      expect(checker.state()).toMatchObject({ status: 'up-to-date' })
      expect(checker.releasePage()).toBeUndefined()
    }
  })

  it('fails quietly, logged, on a network error, an error answer or a tag that is not a version', async () => {
    for (const answer of [
      new Error('offline'),
      { status: 403, body: {} },
      release('nightly'),
      { status: 200, body: 'x' }
    ]) {
      const { checker, log } = setup(answer as LatestRelease | Error)
      await checker.check()
      expect(checker.state()).toMatchObject({ status: 'error' })
      expect(log.error).toHaveBeenCalledOnce()
    }
  })

  // The tag goes into the page's address: a strange one must not lead elsewhere.
  it('puts the tag in the release page address encoded', async () => {
    const { checker } = setup(release('v2.0.0-rc.1+build/../x'))
    await checker.check()
    expect(checker.state()).toMatchObject({ status: 'error' })

    const ok = setup(release('v2.0.0-rc.1'))
    await ok.checker.check()
    expect(ok.checker.releasePage()).toBe('https://github.com/acme/notes/releases/tag/v2.0.0-rc.1')
  })

  it('compares a running version with build metadata by its version', async () => {
    const clock = fakeClock(0)
    const checker = createUpdateChecker({
      repo: REPO,
      currentVersion: '1.2.0+build.5',
      fetchLatest: async () => release('v1.3.0'),
      timers: clock.timers,
      now: clock.now,
      onChange: () => {},
      log: { error: vi.fn() }
    })
    await checker.check()
    expect(checker.state()).toMatchObject({ status: 'available', version: '1.3.0' })
  })

  it('fails, logged, when the running version is not one', async () => {
    const clock = fakeClock(0)
    const log = { error: vi.fn() }
    const checker = createUpdateChecker({
      repo: REPO,
      currentVersion: 'dev',
      fetchLatest: async () => release('v1.3.0'),
      timers: clock.timers,
      now: clock.now,
      onChange: () => {},
      log
    })
    await checker.check()
    expect(checker.state()).toMatchObject({ status: 'error' })
    expect(log.error).toHaveBeenCalledOnce()
  })

  it('stops telling of an update a later check finds no newer than the app', async () => {
    const { checker } = setup(release('v1.3.0'), release('v1.2.0'))
    await checker.check()
    await checker.check()
    expect(checker.state()).toMatchObject({ status: 'up-to-date' })
    expect(checker.releasePage()).toBeUndefined()
  })

  // Pushing to a window that is closing throws: the check, and the next ones, go on.
  it('goes on checking when telling of a state fails', async () => {
    const clock = fakeClock(0)
    const log = { error: vi.fn() }
    const fetchLatest = vi.fn(async () => release('v1.3.0'))
    const checker = createUpdateChecker({
      repo: REPO,
      currentVersion: '1.2.0',
      fetchLatest,
      timers: clock.timers,
      now: clock.now,
      onChange: () => {
        throw new Error('Object has been destroyed')
      },
      log
    })

    await expect(checker.check()).resolves.toBeUndefined()
    expect(checker.state()).toMatchObject({ status: 'available' })
    checker.start()
    await clock.advance(10_000 + 6 * HOUR)
    expect(fetchLatest).toHaveBeenCalledTimes(3)
  })

  it('keeps one timer when stopped and started again while a check runs', async () => {
    const clock = fakeClock(0)
    let answer!: (value: LatestRelease) => void
    const checker = createUpdateChecker({
      repo: REPO,
      currentVersion: '1.2.0',
      fetchLatest: () => new Promise<LatestRelease>((resolve) => (answer = resolve)),
      timers: clock.timers,
      now: clock.now,
      onChange: () => {},
      log: { error: vi.fn() }
    })
    checker.start()
    await clock.advance(10_000)
    checker.stop()
    checker.start()
    answer(release('v1.2.0'))
    await clock.advance(0)

    expect(clock.pendingTimers()).toBe(1)
  })

  it('checks once at a time', async () => {
    const { checker, fetchLatest } = setup(release('v1.3.0'))
    await Promise.all([checker.check(), checker.check()])
    expect(fetchLatest).toHaveBeenCalledOnce()
  })

  it('keeps telling of an update when a later check fails', async () => {
    const { checker } = setup(release('v1.3.0'), new Error('offline'))
    await checker.check()
    await checker.check()
    expect(checker.state()).toMatchObject({ status: 'available', version: '1.3.0' })
  })

  it('checks a little after it starts, then every 6 hours, until it stops', async () => {
    const { checker, clock, fetchLatest } = setup(release('v1.2.0'))
    checker.start()
    await clock.advance(9_000)
    expect(fetchLatest).not.toHaveBeenCalled()
    await clock.advance(1_000)
    expect(fetchLatest).toHaveBeenCalledTimes(1)
    await clock.advance(6 * HOUR)
    expect(fetchLatest).toHaveBeenCalledTimes(2)

    checker.stop()
    await clock.advance(12 * HOUR)
    expect(fetchLatest).toHaveBeenCalledTimes(2)
    expect(clock.pendingTimers()).toBe(0)
  })
})

describe('createUpdateHandlers', () => {
  const guard = (event: { trusted: boolean }): void => {
    if (!event.trusted) throw new Error('Untrusted IPC sender')
  }

  it('answers the state, and opens the release page of an available update', async () => {
    const { checker } = setup(release('v1.3.0'))
    await checker.check()
    const openExternal = vi.fn(async () => {})
    const handlers = createUpdateHandlers({ checker, guard, openExternal })

    expect(handlers.get({ trusted: true })).toMatchObject({ status: 'available', version: '1.3.0' })
    await handlers.open({ trusted: true })
    expect(openExternal).toHaveBeenCalledWith('https://github.com/acme/notes/releases/tag/v1.3.0')
  })

  it('opens nothing without an update, and answers idle without a checker', async () => {
    const openExternal = vi.fn(async () => {})
    const handlers = createUpdateHandlers({ checker: undefined, guard, openExternal })
    expect(handlers.get({ trusted: true })).toEqual({ status: 'idle' })
    await handlers.open({ trusted: true })
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('refuses an untrusted sender', () => {
    const handlers = createUpdateHandlers({ checker: undefined, guard, openExternal: vi.fn() })
    expect(() => handlers.get({ trusted: false })).toThrow('Untrusted IPC sender')
    expect(() => handlers.open({ trusted: false })).toThrow('Untrusted IPC sender')
  })
})
