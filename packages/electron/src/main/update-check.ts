// The app's update notice (`desktop.updates`): the packaged app asks GitHub for the repository's
// latest published release (drafts and pre-releases are not "latest") a little after it starts,
// then every 6 hours. A newer version shows an update pill; the pill opens the release page,
// whose address the host builds itself. It installs nothing: the user downloads the release.
import type { DesktopTimers } from '@nuxtbuilder/kit/main'

/** The channel the host pushes each new `UpdateState` to the windows on (`onUpdate`). */
export const UPDATE_CHANNEL = 'desktop:update-changed'

/** What the update pill shows. */
export type UpdateState =
  /** Not checked yet, or the app checks for none (no `desktop.updates`, or not packaged). */
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date'; checkedAt: number }
  | { status: 'available'; version: string; checkedAt: number }
  /** The last check failed (offline, rate-limited…); the next one tries again. */
  | { status: 'error'; checkedAt: number }

/** GitHub's answer for the latest release: its HTTP status and JSON body. */
export interface LatestRelease {
  status: number
  body: unknown
}

const FIRST_CHECK_DELAY_MS = 10_000
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

// `1.2.3` or `1.2.3-beta.1`, with an optional `v`: nothing else, as the tag goes into an address.
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/** Orders two versions (`VERSION`): negative when `a` is older, 0 when equal, positive when newer. */
export function compareVersions(a: string, b: string): number {
  const [, ...left] = VERSION.exec(a) ?? []
  const [, ...right] = VERSION.exec(b) ?? []
  for (let index = 0; index < 3; index++) {
    const difference = Number(left[index]) - Number(right[index])
    if (difference !== 0) return difference
  }
  const [leftPre, rightPre] = [left[3], right[3]]
  if (leftPre === rightPre) return 0
  // A pre-release comes before its release.
  if (leftPre === undefined) return 1
  if (rightPre === undefined) return -1
  return leftPre.localeCompare(rightPre, 'en', { numeric: true })
}

export interface UpdateCheckerOptions {
  /** `owner/repo` on GitHub (checked by `checkGitHubRepository`). */
  repo: string
  /** The running app's version (`app.getVersion()`). */
  currentVersion: string
  /** Asks GitHub for `repo`'s latest release; rejects when it cannot be reached. */
  fetchLatest: (repo: string) => Promise<LatestRelease>
  timers: DesktopTimers
  now: () => number
  /** Called with each new state, to push it to the windows. */
  onChange: (state: UpdateState) => void
  log: Pick<Console, 'error'>
}

export interface UpdateChecker {
  state(): UpdateState
  /** Checks now; while a check runs, resolves when that one ends. Never rejects. */
  check(): Promise<void>
  /** The page of the available update's release, or `undefined` when there is none. */
  releasePage(): string | undefined
  /** Checks a little after now, then every 6 hours. */
  start(): void
  stop(): void
}

export function createUpdateChecker({
  repo,
  currentVersion,
  fetchLatest,
  timers,
  now,
  onChange,
  log
}: UpdateCheckerOptions): UpdateChecker {
  let state: UpdateState = { status: 'idle' }
  let tag: string | undefined
  let running: Promise<void> | undefined
  let timer: unknown
  // Bumped by each start and stop: a check that ends after them re-arms no timer of its own.
  let generation = 0
  let started = false
  // Build metadata (`1.2.3+build.5`) does not order versions.
  const current = currentVersion.replace(/\+.*$/, '')

  const set = (next: UpdateState): void => {
    state = next
    try {
      onChange(next)
    } catch (error) {
      // The state is kept for the pages that ask; only this push was lost.
      log.error('[updates] could not tell the windows of the update state', error)
    }
  }

  /** The newer version GitHub's answer names, `null` for none, or throws for a bad answer. */
  const newerTag = ({ status, body }: LatestRelease): string | null => {
    // A repository with no published release yet.
    if (status === 404) return null
    if (status !== 200) throw new Error(`GitHub answered ${status}`)
    const latest = (body as { tag_name?: unknown } | null)?.tag_name
    if (typeof latest !== 'string' || !VERSION.test(latest)) {
      throw new Error(`The latest release's tag is not a version: ${JSON.stringify(latest)}`)
    }
    if (!VERSION.test(current))
      throw new Error(`The app's version is not one: ${JSON.stringify(currentVersion)}`)
    return compareVersions(latest, current) > 0 ? latest : null
  }

  const run = async (): Promise<void> => {
    // An update already found stays shown while the next check runs, and if it fails.
    if (state.status !== 'available') set({ status: 'checking' })
    try {
      const found = newerTag(await fetchLatest(repo))
      tag = found ?? undefined
      set(
        found === null
          ? { status: 'up-to-date', checkedAt: now() }
          : { status: 'available', version: found.replace(/^v/, ''), checkedAt: now() }
      )
    } catch (error) {
      log.error('[updates] could not check for an update', error)
      if (state.status !== 'available') set({ status: 'error', checkedAt: now() })
    }
  }

  const schedule = (delay: number): void => {
    const scheduledBy = generation
    timer = timers.setTimeout(() => {
      timer = undefined
      void checker.check().then(() => {
        if (started && scheduledBy === generation) schedule(CHECK_INTERVAL_MS)
      })
    }, delay)
  }

  const checker: UpdateChecker = {
    state: () => state,
    check: () => (running ??= run().finally(() => (running = undefined))),
    releasePage: () =>
      state.status === 'available' && tag !== undefined
        ? `https://github.com/${repo}/releases/tag/${encodeURIComponent(tag)}`
        : undefined,
    start() {
      if (started) return
      started = true
      generation++
      schedule(FIRST_CHECK_DELAY_MS)
    },
    stop() {
      started = false
      generation++
      if (timer !== undefined) timers.clearTimeout(timer)
      timer = undefined
    }
  }
  return checker
}

export interface UpdateHandlersOptions<E> {
  /** `undefined` when the app checks for no update. */
  checker: UpdateChecker | undefined
  guard: (event: E) => void
  openExternal: (url: string) => Promise<void>
}

/** The `desktop:get-update` and `desktop:open-update` handlers, for trusted pages only. */
export function createUpdateHandlers<E>({
  checker,
  guard,
  openExternal
}: UpdateHandlersOptions<E>): {
  get(event: E): UpdateState
  open(event: E): Promise<void>
} {
  return {
    get(event) {
      guard(event)
      return checker?.state() ?? { status: 'idle' }
    },
    // The page asks to open "the update": the address is the host's own, never the page's.
    open(event) {
      guard(event)
      const page = checker?.releasePage()
      return page === undefined ? Promise.resolve() : openExternal(page)
    }
  }
}
