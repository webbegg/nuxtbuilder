import { z } from 'zod'
import {
  defineAction,
  defineDesktopMain,
  errorMessage,
  nodeTimers,
  type DesktopMainRegister,
  type DesktopTimers
} from '@nuxtbuilder/kit/main'
import {
  GH_ARGS,
  GH_REPOSITORIES_ARGS,
  GH_UNREAD_ARGS,
  GH_USER_ARGS,
  findInstalledGh,
  ghApiArgs,
  ghGraphqlArgs,
  runProgram,
  type RunProgram
} from './gh'
import {
  GITHUB_CHANNELS,
  MAX_UNREAD_COMMENTS,
  accountFrom,
  isPullRequestUrl,
  notificationSettingsProblem,
  parseNotificationSettings,
  pullRequestsFrom,
  repositoriesFrom,
  unreadCommentFrom,
  unreadEntriesFrom,
  watchedPullRequestsFrom,
  watchedPullRequestsQuery,
  watchedSearches,
  type GithubAccount,
  type GithubNotificationSettings,
  type GithubNotificationState,
  type GithubUnreadList,
  type PullRequest,
  type PullRequestList,
  type RepositoryList
} from './github'

/** The `storage` key of the `GithubNotificationSettings`. */
const NOTIFICATIONS_KEY = 'notifications'

/**
 * The `storage` key of the pull requests the check has seen: their URLs by watched search id
 * (`owner/name#new`, `owner/name#review`). A search with no entry learns on its next check.
 */
const SEEN_KEY = 'seen-pull-requests'

/** How often the new pull request check runs while the app runs, as often as the panel refreshes. */
export const CHECK_INTERVAL_MS = 2 * 60_000

/** The most notifications one check shows; the other new pull requests are only marked seen. */
export const MAX_NOTIFICATIONS_PER_CHECK = 5

/** The most pull request URLs kept as seen for each search. */
const MAX_SEEN = 100

type Seen = Record<string, string[]>

const refusal = (action: string, reason: string) => new Error(`Plugin "github" cannot ${action}: ${reason}`)

/** The first line of a failure, without the rest of what the CLI printed. */
const firstLine = (cause: unknown) => errorMessage(cause).split('\n')[0]!.trim()

/** What the main module is built from; tests replace it with a fake. */
export interface GithubMainDependencies {
  gh: {
    /** The path of the installed `gh`, or `undefined` when it is not installed. */
    find: () => Promise<string | undefined>
    run: RunProgram
  }
  /** Runs the new pull request check; the Node timers unless given. */
  timers?: DesktopTimers
  /** Where a failed check is reported; the console unless given. */
  log?: Pick<Console, 'warn'>
}

/**
 * The plugin's main module. The pull requests come from the GitHub CLI, signed in on its own
 * (`gh auth login`); the plugin never sees a token. It stores only the notification settings
 * and the pull requests the new pull request check has seen.
 */
export const createGithubMain = ({ gh, timers = nodeTimers, log = console }: GithubMainDependencies): DesktopMainRegister =>
  defineDesktopMain(({ handle, onStart, onStop, onResume, storage, openExternal, notify, addAction }) => {
    /** The CLI's JSON answer to `args`; `undefined` when it is not installed. */
    // `signal`, the assistant's run, kills the query when the run stops.
    async function ghJson(args: readonly string[], action: string, signal?: AbortSignal): Promise<unknown> {
      const program = await gh.find()
      if (program === undefined) return undefined
      let output: string
      try {
        output = await (signal ? gh.run(program, [...args], { signal }) : gh.run(program, [...args]))
      } catch (cause) {
        throw new Error(`The GitHub CLI could not ${action} (${firstLine(cause)}). Sign in with \`gh auth login\`.`, { cause })
      }
      try {
        return JSON.parse(output)
      } catch (cause) {
        throw new Error('The GitHub CLI did not answer JSON.', { cause })
      }
    }

    async function pullRequests(signal?: AbortSignal): Promise<PullRequestList> {
      const answer = await ghJson(GH_ARGS, 'list your pull requests', signal)
      return answer === undefined ? { source: 'none' } : { source: 'gh', ...pullRequestsFrom(answer) }
    }

    handle(GITHUB_CHANNELS.pullRequests, () => pullRequests())

    async function unread(signal?: AbortSignal): Promise<GithubUnreadList> {
      const answer = await ghJson(GH_UNREAD_ARGS, 'list your unread notifications', signal)
      if (answer === undefined) return { source: 'none' }
      const entries = unreadEntriesFrom(answer)
      // The latest comment text of the newest notifications that are about a comment; one that
      // cannot be read only loses its `comment`.
      const notifications = await Promise.all(
        entries.map(async ({ unread, commentPath }, index) => {
          if (commentPath === undefined || index >= MAX_UNREAD_COMMENTS) return unread
          try {
            const comment = unreadCommentFrom(await ghJson(ghApiArgs(commentPath), 'read a comment', signal))
            return comment === undefined ? unread : { ...unread, comment }
          } catch (error) {
            // A stopped run stops, rather than answering without the comments.
            if (signal?.aborted) throw error
            return unread
          }
        })
      )
      return { source: 'gh', notifications }
    }

    handle(GITHUB_CHANNELS.unread, () => unread())

    // The same reads for the assistant (kit ADR 0009). They never write to GitHub.
    addAction(
      defineAction({
        name: 'pull-requests',
        title: 'List my pull requests',
        description:
          'The open GitHub pull requests waiting for the user\'s review (toReview) and the user\'s own (mine): repo, number, title, author, review state, checks and URL. `source` is none when the GitHub CLI is not installed.',
        input: z.object({}),
        readOnly: true,
        run: (_input, { signal }) => pullRequests(signal)
      })
    )
    addAction(
      defineAction({
        name: 'notifications',
        title: 'Read my unread GitHub notifications',
        description:
          'The user\'s unread GitHub notifications, newest first, with the latest comment\'s text for the newest ones about a comment.',
        input: z.object({}),
        readOnly: true,
        run: (_input, { signal }) => unread(signal)
      })
    )

    handle(GITHUB_CHANNELS.open, async (_event, url) => {
      if (!isPullRequestUrl(url)) throw refusal('open the pull request', 'that is not a GitHub pull request URL.')
      await openExternal(url)
    })

    async function account(): Promise<GithubAccount> {
      const program = await gh.find()
      if (program === undefined) return { status: 'none' }
      let output: string
      try {
        output = await gh.run(program, [...GH_USER_ARGS])
      } catch (cause) {
        return { status: 'signed-out', reason: firstLine(cause) }
      }
      let answer: unknown
      try {
        answer = JSON.parse(output)
      } catch {
        return { status: 'signed-out', reason: 'The GitHub CLI did not answer JSON.' }
      }
      return accountFrom(answer) ?? { status: 'signed-out', reason: 'The GitHub CLI named no account.' }
    }

    handle(GITHUB_CHANNELS.account, () => account())

    handle(GITHUB_CHANNELS.repositories, async (): Promise<RepositoryList> => {
      const answer = await ghJson(GH_REPOSITORIES_ARGS, 'list your repositories')
      return answer === undefined ? { source: 'none' } : { source: 'gh', repositories: repositoriesFrom(answer) }
    })

    // New pull request notifications (Settings → Notifications), checked here in the main
    // process while the app runs, whether or not a page shows the pull requests.

    const notificationSettings = async (): Promise<GithubNotificationSettings> =>
      parseNotificationSettings(await storage.get(NOTIFICATIONS_KEY))

    async function notificationState(): Promise<GithubNotificationState> {
      const settings = await notificationSettings()
      return { ...settings, available: (await account()).status === 'signed-in' }
    }

    async function seenPullRequests(): Promise<Seen> {
      const saved = await storage.get(SEEN_KEY)
      if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {}
      return Object.fromEntries(
        Object.entries(saved).flatMap(([id, urls]) =>
          Array.isArray(urls) ? [[id, urls.filter((url): url is string => typeof url === 'string')]] : []
        )
      )
    }

    handle(GITHUB_CHANNELS.notificationSettings, () => notificationState())

    handle(GITHUB_CHANNELS.setNotificationSettings, async (_event, request) => {
      const problem = notificationSettingsProblem(request)
      if (problem !== undefined) throw refusal('save the notification settings', problem)
      const next = parseNotificationSettings(request)
      const before = new Set(watchedSearches(await notificationSettings()).map(({ id }) => id))
      await storage.set(NOTIFICATIONS_KEY, next)
      // Keep only what searches that stay on have seen: a search turned on, or of a repository
      // just added, learns the pull requests already there on its first check.
      const kept = new Set(watchedSearches(next).filter(({ id }) => before.has(id)).map(({ id }) => id))
      const seen = await seenPullRequests()
      await storage.set(SEEN_KEY, Object.fromEntries(Object.entries(seen).filter(([id]) => kept.has(id))))
      return notificationState()
    })

    const notification = (pr: PullRequest, review: boolean) => ({
      title: review ? 'Review requested' : 'New pull request',
      body: `${pr.repo}#${pr.number} ${pr.title} · by ${pr.author}`,
      onClick: () => openExternal(pr.url)
    })

    async function checkNewPullRequests(): Promise<void> {
      const searches = watchedSearches(await notificationSettings())
      if (searches.length === 0) return
      const answer = await ghJson(ghGraphqlArgs(watchedPullRequestsQuery(searches)), 'check for new pull requests')
      if (answer === undefined) return
      const seen = await seenPullRequests()
      const next: Seen = {}
      // A pull request new to a review request search wins over the same one new to the repository.
      const fresh = new Map<string, { pr: PullRequest; review: boolean }>()
      for (const { search, pullRequests } of watchedPullRequestsFrom(answer, searches)) {
        const before = seen[search.id]
        const urls = pullRequests.map(({ url }) => url)
        next[search.id] = [...new Set([...urls, ...(before ?? [])])].slice(0, MAX_SEEN)
        if (before === undefined) continue
        for (const pr of pullRequests) {
          if (before.includes(pr.url)) continue
          const review = search.kind === 'review'
          if (!fresh.get(pr.url)?.review) fresh.set(pr.url, { pr, review })
        }
      }
      await storage.set(SEEN_KEY, next)
      for (const { pr, review } of [...fresh.values()].slice(0, MAX_NOTIFICATIONS_PER_CHECK)) {
        notify(notification(pr, review))
      }
    }

    let timer: unknown
    let running: Promise<void> | undefined
    let stopped = false

    /** Runs a check now unless one is running, then the next one `CHECK_INTERVAL_MS` later. */
    function check(): Promise<void> {
      running ??= checkNewPullRequests()
        .catch((error: unknown) => log.warn('[github] could not check for new pull requests', error))
        .finally(() => {
          running = undefined
          if (timer !== undefined) timers.clearTimeout(timer)
          timer = stopped ? undefined : timers.setTimeout(() => void check(), CHECK_INTERVAL_MS)
        })
      return running
    }

    onStart(() => {
      stopped = false
      void check()
    })
    // Timers do not run during sleep: check on waking up.
    onResume(() => void check())
    onStop(() => {
      stopped = true
      if (timer !== undefined) timers.clearTimeout(timer)
      timer = undefined
    })
  })

export default createGithubMain({ gh: { find: findInstalledGh, run: runProgram } })
