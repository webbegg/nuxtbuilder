// The user's GitHub pull requests as the renderer sees them, the channels that read and open
// them, the query the GitHub CLI runs, and the parser and grouping both halves share. Free of
// Nuxt, Electron and Node imports. The CLI keeps its own sign-in: no token passes through here.

export const GITHUB_CHANNELS = {
  /** Answers the `PullRequestList`. */
  pullRequests: 'plugin:github:pull-requests',
  /** Opens the github.com pull request URL it is given in the default browser. */
  open: 'plugin:github:open',
  /** Answers the `GithubAccount` the GitHub CLI is signed in to. */
  account: 'plugin:github:account',
  /** Answers the `RepositoryList` the account can see, to add to the watched repositories. */
  repositories: 'plugin:github:repositories',
  /** Answers the `GithubNotificationState`. */
  notificationSettings: 'plugin:github:notification-settings',
  /** Saves `GithubNotificationSettings`; answers the `GithubNotificationState`. */
  setNotificationSettings: 'plugin:github:set-notification-settings',
  /**
   * Answers the `GithubUnreadList`: GitHub's unread notifications, newest first, or
   * `{ source: 'none' }` when the GitHub CLI is not installed. Takes no argument.
   */
  unread: 'plugin:github:unread'
} as const

export type GithubChannel = (typeof GITHUB_CHANNELS)[keyof typeof GITHUB_CHANNELS]

/** The pull request's review decision; `none` when the repository asks for no review. */
export type ReviewState = 'review_required' | 'changes_requested' | 'approved' | 'none'

/** The checks of the pull request's last commit; `none` when it has none. */
export type ChecksState = 'pass' | 'fail' | 'pending' | 'none'

export interface PullRequest {
  url: string
  /** `owner/name`. */
  repo: string
  number: number
  title: string
  /** The author's login; `ghost` for a deleted account. */
  author: string
  /** ISO 8601. */
  updatedAt: string
  review: ReviewState
  checks: ChecksState
  /** The reviewers whose latest review approves. */
  approvals: number
  /** The conversation's comments plus the review threads on the code. */
  comments: number
}

export interface PullRequests {
  /** Open pull requests whose review is requested from the user. */
  toReview: PullRequest[]
  /** The user's own open pull requests, drafts left out. */
  mine: PullRequest[]
}

/** The pull requests from the GitHub CLI; `none` when the CLI is not installed. */
export type PullRequestList = ({ source: 'gh' } & PullRequests) | { source: 'none' }

/** The most pull requests listed in each search. */
export const MAX_PULL_REQUESTS = 50

export const TO_REVIEW_SEARCH = 'is:pr is:open archived:false review-requested:@me sort:updated-desc'
export const MINE_SEARCH = 'is:pr is:open archived:false draft:false author:@me sort:updated-desc'

const PULL_REQUEST_FIELDS = `... on PullRequest {
      number
      title
      url
      updatedAt
      repository { nameWithOwner }
      author { login }
      reviewDecision
      latestOpinionatedReviews(first: 100) { nodes { state } }
      comments { totalCount }
      reviewThreads { totalCount }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    }`

/** Both searches in one GraphQL request, for `gh api graphql`. */
export const PULL_REQUESTS_QUERY = `query {
  toReview: search(type: ISSUE, first: ${MAX_PULL_REQUESTS}, query: "${TO_REVIEW_SEARCH}") {
    nodes { ${PULL_REQUEST_FIELDS} }
  }
  mine: search(type: ISSUE, first: ${MAX_PULL_REQUESTS}, query: "${MINE_SEARCH}") {
    nodes { ${PULL_REQUEST_FIELDS} }
  }
}`

const PULL_REQUEST_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/

/** Whether `url` is a github.com pull request page, the only thing the open channel opens. */
export const isPullRequestUrl = (url: unknown): url is string =>
  typeof url === 'string' && PULL_REQUEST_URL.test(url)

const REVIEW_STATES: Record<string, ReviewState> = {
  REVIEW_REQUIRED: 'review_required',
  CHANGES_REQUESTED: 'changes_requested',
  APPROVED: 'approved'
}

const CHECKS_STATES: Record<string, ChecksState> = {
  SUCCESS: 'pass',
  FAILURE: 'fail',
  ERROR: 'fail',
  PENDING: 'pending',
  EXPECTED: 'pending'
}

type Json = Record<string, unknown>
const object = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {})
const string = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
const count = (value: unknown): number => {
  const total = object(value).totalCount
  return typeof total === 'number' ? total : 0
}

function pullRequestFrom(value: unknown): PullRequest | undefined {
  const node = object(value)
  const { number, title, updatedAt } = node
  const url = string(node.url)
  const repo = string(object(node.repository).nameWithOwner)
  if (!isPullRequestUrl(url) || repo === undefined || typeof number !== 'number') return undefined
  if (typeof title !== 'string' || typeof updatedAt !== 'string') return undefined
  const commits = object(node.commits).nodes
  const lastCommit = Array.isArray(commits) ? object(object(commits.at(-1)).commit) : {}
  const reviews = object(node.latestOpinionatedReviews).nodes
  return {
    url,
    repo,
    number,
    title,
    author: string(object(node.author).login) ?? 'ghost',
    updatedAt,
    review: REVIEW_STATES[string(node.reviewDecision) ?? ''] ?? 'none',
    checks: CHECKS_STATES[string(object(lastCommit.statusCheckRollup).state) ?? ''] ?? 'none',
    approvals: Array.isArray(reviews) ? reviews.filter((review) => object(review).state === 'APPROVED').length : 0,
    comments: count(node.comments) + count(node.reviewThreads)
  }
}

function searchFrom(value: unknown): PullRequest[] {
  const nodes = object(value).nodes
  if (!Array.isArray(nodes)) return []
  return nodes.map(pullRequestFrom).filter((pr): pr is PullRequest => pr !== undefined)
}

/** The pull requests in `gh api graphql`'s answer to `PULL_REQUESTS_QUERY`, malformed nodes skipped. */
export function pullRequestsFrom(answer: unknown): PullRequests {
  const data = object(object(answer).data)
  return { toReview: searchFrom(data.toReview), mine: searchFrom(data.mine) }
}

export interface LaneRow {
  pr: PullRequest
  /** Whether the user wrote it (else the user's review is requested). */
  mine: boolean
  /** Why it is in its lane, such as `changes requested`. */
  reason: string
}

export interface Lanes {
  /** Waiting on the user: the review requests, then the user's pull requests with changes requested. */
  yourMove: LaneRow[]
  /** The user's other pull requests, waiting on someone else. */
  waiting: LaneRow[]
}

const WAITING_REASONS: Record<Exclude<ReviewState, 'changes_requested'>, string> = {
  approved: 'approved · ready to merge',
  review_required: 'awaiting review',
  none: 'open'
}

/** A lane's rows, the latest update first (an unreadable date last). */
function latestFirst(rows: LaneRow[]): LaneRow[] {
  const time = (row: LaneRow) => Date.parse(row.pr.updatedAt) || 0
  return rows.sort((a, b) => time(b) - time(a))
}

/** The pull requests grouped by who has to act next, each lane the latest update first. */
export function lanes({ toReview, mine }: PullRequests): Lanes {
  return {
    yourMove: latestFirst([
      ...toReview.map((pr) => ({ pr, mine: false, reason: `review for ${pr.author}` })),
      ...mine.filter((pr) => pr.review === 'changes_requested').map((pr) => ({ pr, mine: true, reason: 'changes requested' }))
    ]),
    waiting: latestFirst(
      mine.flatMap((pr) => (pr.review === 'changes_requested' ? [] : [{ pr, mine: true, reason: WAITING_REASONS[pr.review] }]))
    )
  }
}

// The unread notifications (the `plugin:github:unread` channel), then the account, the
// repositories it can see, and the new pull request notifications (Settings → Integrations and
// Settings → Notifications).

/** The latest comment of an unread notification that is about a comment. */
export interface GithubUnreadComment {
  /** The author's login; `ghost` for a deleted account. */
  author: string
  /** At most `MAX_COMMENT_CHARS` characters. */
  body: string
  /** The comment's github.com page. */
  url: string
}

/** One of GitHub's own unread notifications (the thread is unread on github.com). */
export interface GithubUnread {
  /** The notification thread's id. */
  id: string
  /** Why it reached the user: `review_requested`, `mention`, `comment`, `author`, ... */
  reason: string
  /** The subject's type: `PullRequest`, `Issue`, `Commit`, ... */
  type: string
  /** `owner/name`. */
  repo: string
  title: string
  /** The subject's github.com page; the repository's page when the subject has none. */
  url: string
  /** ISO 8601. */
  updatedAt: string
  /** Present when the notification is about a comment and it could be read. */
  comment?: GithubUnreadComment
}

/** What the unread channel answers: the notifications, or `none` when `gh` is not installed. */
export type GithubUnreadList = { source: 'gh'; notifications: GithubUnread[] } | { source: 'none' }

/** The most unread notifications listed. */
export const MAX_UNREAD = 50

/** The latest comment is read for at most this many of the newest notifications. */
export const MAX_UNREAD_COMMENTS = 20

/** The most characters of a comment kept. */
export const MAX_COMMENT_CHARS = 2000

const API_URL = /^https:\/\/api\.github\.com\/(repos\/[\w.-]+\/[\w.-]+\/[\w./-]+)$/

/** The path of a `https://api.github.com/repos/...` URL, to give `gh api`; `undefined` for any other URL. */
export function apiPathFrom(url: unknown): string | undefined {
  const path = typeof url === 'string' ? API_URL.exec(url)?.[1] : undefined
  return path === undefined || path.split('/').includes('..') ? undefined : path
}

const SUBJECT_API_URL = /^https:\/\/api\.github\.com\/repos\/([\w.-]+\/[\w.-]+)\/(\w+)\/([\w.-]+)$/
const SUBJECT_PAGES: Record<string, string> = { pulls: 'pull', issues: 'issues', commits: 'commit' }

/** The github.com page of a subject's API URL inside `repo`; `undefined` when it has none (a release, a check suite). */
function subjectPage(repo: string, apiUrl: unknown): string | undefined {
  const match = typeof apiUrl === 'string' ? SUBJECT_API_URL.exec(apiUrl) : null
  const page = match === null ? undefined : SUBJECT_PAGES[match[2]!]
  if (match === null || page === undefined || match[1] !== repo) return undefined
  return `https://github.com/${repo}/${page}/${match[3]}`
}

/** An unread notification, and the API path of its latest comment when it is about a comment. */
export interface UnreadEntry {
  unread: GithubUnread
  commentPath?: string
}

function unreadEntryFrom(value: unknown): UnreadEntry | undefined {
  const node = object(value)
  const { id, reason, unread, updated_at: updatedAt } = node
  const subject = object(node.subject)
  const repository = object(node.repository)
  const repo = string(repository.full_name)
  const title = string(subject.title)
  const type = string(subject.type)
  if (typeof id !== 'string' || typeof reason !== 'string' || typeof updatedAt !== 'string') return undefined
  if (!isRepositoryName(repo) || title === undefined || type === undefined || unread === false) return undefined
  const commentPath = subject.latest_comment_url === subject.url ? undefined : apiPathFrom(subject.latest_comment_url)
  return {
    unread: {
      id,
      reason,
      type,
      repo,
      title,
      url: subjectPage(repo, subject.url) ?? string(repository.html_url) ?? `https://github.com/${repo}`,
      updatedAt
    },
    ...(commentPath === undefined ? {} : { commentPath })
  }
}

/** The unread notifications in `gh api notifications`' answer, malformed ones skipped, newest first, at most `MAX_UNREAD`. */
export function unreadEntriesFrom(answer: unknown): UnreadEntry[] {
  if (!Array.isArray(answer)) return []
  const time = ({ unread }: UnreadEntry) => Date.parse(unread.updatedAt) || 0
  return answer
    .flatMap((value) => unreadEntryFrom(value) ?? [])
    .sort((a, b) => time(b) - time(a))
    .slice(0, MAX_UNREAD)
}

/** The comment in `gh api`'s answer for a comment URL; `undefined` when it is unreadable. */
export function unreadCommentFrom(answer: unknown): GithubUnreadComment | undefined {
  const comment = object(answer)
  const body = string(comment.body)
  const url = string(comment.html_url)
  if (body === undefined || url === undefined) return undefined
  return { author: string(object(comment.user).login) ?? 'ghost', body: body.slice(0, MAX_COMMENT_CHARS), url }
}

/** Who the GitHub CLI is signed in as; `none` when the CLI is not installed. */
export type GithubAccount =
  | { status: 'signed-in'; login: string }
  | { status: 'signed-out'; reason: string }
  | { status: 'none' }

/** The login in `gh api user`'s answer; `undefined` when there is none. */
export function accountFrom(answer: unknown): GithubAccount | undefined {
  const login = string(object(answer).login)
  return login === undefined || login === '' ? undefined : { status: 'signed-in', login }
}

export interface Repository {
  /** `owner/name`. */
  name: string
  description: string
}

/** The repositories the account can see; `none` when the CLI is not installed. */
export type RepositoryList = { source: 'gh'; repositories: Repository[] } | { source: 'none' }

/** The most repositories listed to add from: the most recently pushed first. */
export const MAX_REPOSITORIES = 100

/** The repositories the account owns, collaborates on or reaches through its organizations. */
export const REPOSITORIES_QUERY = `query {
  viewer {
    repositories(first: ${MAX_REPOSITORIES}, affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER], orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes { nameWithOwner description }
    }
  }
}`

/** The repositories in `gh api graphql`'s answer to `REPOSITORIES_QUERY`, malformed ones skipped. */
export function repositoriesFrom(answer: unknown): Repository[] {
  const nodes = object(object(object(object(answer).data).viewer).repositories).nodes
  if (!Array.isArray(nodes)) return []
  return nodes.flatMap((value) => {
    const node = object(value)
    const name = string(node.nameWithOwner)
    return isRepositoryName(name) ? [{ name, description: string(node.description) ?? '' }] : []
  })
}

const REPOSITORY_NAME = /^[\w.-]+\/[\w.-]+$/

/** Whether `value` is an `owner/name`, the only thing put in a search. */
export const isRepositoryName = (value: unknown): value is string =>
  typeof value === 'string' && REPOSITORY_NAME.test(value)

/** A watched repository and what of it notifies the user. */
export interface WatchedRepository {
  /** `owner/name`. */
  repo: string
  /** A pull request someone else opens in it. */
  newPullRequests: boolean
  /** A pull request in it that requests the user's review. */
  reviewRequests: boolean
}

export interface GithubNotificationSettings {
  /** The "New GitHub pull requests" switch; nothing is checked while it is off. */
  newPullRequests: boolean
  repositories: WatchedRepository[]
}

export interface GithubNotificationState extends GithubNotificationSettings {
  /** Whether the GitHub CLI is installed and signed in, so the check can run. */
  available: boolean
}

/** The most watched repositories. */
export const MAX_WATCHED_REPOSITORIES = 20

const isWatchedRepository = (value: unknown): value is WatchedRepository => {
  const { repo, newPullRequests, reviewRequests } = object(value)
  return isRepositoryName(repo) && typeof newPullRequests === 'boolean' && typeof reviewRequests === 'boolean'
}

/** Saved settings as the check reads them: anything unreadable is the switch off, unreadable repositories dropped. */
export function parseNotificationSettings(value: unknown): GithubNotificationSettings {
  const { newPullRequests, repositories } = object(value)
  return {
    newPullRequests: newPullRequests === true,
    repositories: Array.isArray(repositories)
      ? repositories
          .filter(isWatchedRepository)
          .map(({ repo, newPullRequests, reviewRequests }) => ({ repo, newPullRequests, reviewRequests }))
      : []
  }
}

/** What is wrong with settings sent to be saved; `undefined` when they can be saved. */
export function notificationSettingsProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'The notification settings must be an object.'
  const { newPullRequests, repositories } = value as Record<string, unknown>
  if (typeof newPullRequests !== 'boolean') return 'The new pull requests switch must be true or false.'
  if (!Array.isArray(repositories)) return 'The repositories must be a list.'
  if (repositories.length > MAX_WATCHED_REPOSITORIES) return `There can be at most ${MAX_WATCHED_REPOSITORIES} repositories.`
  const seen = new Set<string>()
  for (const repository of repositories) {
    if (!isWatchedRepository(repository)) {
      return 'Each repository must be owner/name, with New PRs and Review requests set to true or false.'
    }
    if (seen.has(repository.repo)) return `The repository ${repository.repo} is listed twice.`
    seen.add(repository.repo)
  }
  return undefined
}

/** One search of the new pull request check, `id` naming what its seen pull requests are kept under. */
export interface WatchedSearch {
  id: string
  repo: string
  kind: 'new' | 'review'
}

/** The searches the settings ask for: one per checked box, none while the switch is off. */
export function watchedSearches({ newPullRequests, repositories }: GithubNotificationSettings): WatchedSearch[] {
  if (!newPullRequests) return []
  return repositories.flatMap(({ repo, newPullRequests: opened, reviewRequests }) => [
    ...(opened ? [{ id: `${repo}#new`, repo, kind: 'new' as const }] : []),
    ...(reviewRequests ? [{ id: `${repo}#review`, repo, kind: 'review' as const }] : [])
  ])
}

/** The most pull requests one watched search reads. */
export const MAX_WATCHED_PULL_REQUESTS = 20

const watchedSearch = ({ repo, kind }: WatchedSearch) =>
  kind === 'new'
    ? `is:pr is:open archived:false -author:@me repo:${repo} sort:created-desc`
    : `is:pr is:open archived:false review-requested:@me repo:${repo} sort:updated-desc`

/** Every watched search in one GraphQL request, `s<index>` each. Repository names are checked first. */
export function watchedPullRequestsQuery(searches: WatchedSearch[]): string {
  const parts = searches
    .filter(({ repo }) => isRepositoryName(repo))
    .map(
      (search) =>
        `s${searches.indexOf(search)}: search(type: ISSUE, first: ${MAX_WATCHED_PULL_REQUESTS}, query: "${watchedSearch(search)}") {
    nodes { ${PULL_REQUEST_FIELDS} }
  }`
    )
  return `query {
  ${parts.join('\n  ')}
}`
}

/** Each search's pull requests in the answer to `watchedPullRequestsQuery(searches)`. */
export function watchedPullRequestsFrom(
  answer: unknown,
  searches: WatchedSearch[]
): Array<{ search: WatchedSearch; pullRequests: PullRequest[] }> {
  const data = object(object(answer).data)
  return searches.map((search, index) => ({ search, pullRequests: searchFrom(data[`s${index}`]) }))
}
