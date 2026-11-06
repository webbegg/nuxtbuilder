// The user's GitHub pull requests as the renderer sees them, the channels that read and open
// them, the query the GitHub CLI runs, and the parser and grouping both halves share. Free of
// Nuxt, Electron and Node imports. The CLI keeps its own sign-in: no token passes through here.

export const GITHUB_CHANNELS = {
  /** Answers the `PullRequestList`. */
  pullRequests: 'plugin:github:pull-requests',
  /** Opens the github.com pull request URL it is given in the default browser. */
  open: 'plugin:github:open'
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
