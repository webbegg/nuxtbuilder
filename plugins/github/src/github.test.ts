import { describe, expect, it } from 'vitest'
import { isPullRequestUrl, lanes, pullRequestsFrom, type PullRequest } from './github'

/** A search node the way `gh api graphql` answers it. */
const node = (number: number, overrides: Record<string, unknown> = {}) => ({
  number,
  title: `Title of ${number}`,
  url: `https://github.com/acme/web/pull/${number}`,
  updatedAt: '2026-11-06T08:00:00Z',
  repository: { nameWithOwner: 'acme/web' },
  author: { login: 'dana' },
  reviewDecision: 'REVIEW_REQUIRED',
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
  ...overrides
})

const answer = (toReview: unknown[], mine: unknown[]) => ({
  data: { toReview: { nodes: toReview }, mine: { nodes: mine } }
})

const pr = (number: number, overrides: Partial<PullRequest> = {}): PullRequest => ({
  url: `https://github.com/acme/web/pull/${number}`,
  repo: 'acme/web',
  number,
  title: `Title of ${number}`,
  author: 'dana',
  updatedAt: '2026-11-06T08:00:00Z',
  review: 'review_required',
  checks: 'pass',
  approvals: 0,
  comments: 0,
  ...overrides
})

describe('pullRequestsFrom', () => {
  it('reads both searches into pull requests', () => {
    expect(pullRequestsFrom(answer([node(1)], [node(2, { author: { login: 'me' } })]))).toEqual({
      toReview: [pr(1)],
      mine: [pr(2, { author: 'me' })]
    })
  })

  it('maps the review decision and the checks of the last commit', () => {
    const { mine } = pullRequestsFrom(
      answer(
        [],
        [
          node(1, { reviewDecision: 'CHANGES_REQUESTED', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] } }),
          node(2, { reviewDecision: 'APPROVED', commits: { nodes: [{ commit: { statusCheckRollup: { state: 'ERROR' } } }] } }),
          node(3, { reviewDecision: null, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING' } } }] } }),
          node(4, { commits: { nodes: [{ commit: { statusCheckRollup: { state: 'EXPECTED' } } }] } }),
          node(5, { commits: { nodes: [{ commit: { statusCheckRollup: null } }] } })
        ]
      )
    )
    expect(mine.map(({ review, checks }) => [review, checks])).toEqual([
      ['changes_requested', 'fail'],
      ['approved', 'fail'],
      ['none', 'pending'],
      ['review_required', 'pending'],
      ['review_required', 'none']
    ])
  })

  it('counts the reviewers whose latest review approves, and the comments with the review threads', () => {
    const { toReview } = pullRequestsFrom(
      answer(
        [
          node(1, {
            latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }, { state: 'CHANGES_REQUESTED' }, { state: 'APPROVED' }, null] },
            comments: { totalCount: 3 },
            reviewThreads: { totalCount: 2 }
          }),
          node(2, { latestOpinionatedReviews: null, comments: { totalCount: 'x' } })
        ],
        []
      )
    )
    expect(toReview.map(({ approvals, comments }) => [approvals, comments])).toEqual([
      [2, 5],
      [0, 0]
    ])
  })

  it('names a deleted author "ghost", like GitHub does', () => {
    expect(pullRequestsFrom(answer([node(1, { author: null })], [])).toReview[0]!.author).toBe('ghost')
  })

  it('skips nodes that are not pull requests or have no github.com pull request URL', () => {
    const { toReview } = pullRequestsFrom(
      answer([{}, null, node(1, { url: 'https://evil.example/acme/web/pull/1' }), node(2, { number: '2' }), node(3)], [])
    )
    expect(toReview).toEqual([pr(3)])
  })

  it('answers empty lists for an answer without data', () => {
    expect(pullRequestsFrom({})).toEqual({ toReview: [], mine: [] })
    expect(pullRequestsFrom('nope')).toEqual({ toReview: [], mine: [] })
  })
})

describe('lanes', () => {
  it('puts the review requests and your pull requests with changes requested in "your move", the rest in "waiting"', () => {
    const result = lanes({
      toReview: [pr(1, { author: 'lucia' })],
      mine: [pr(2, { review: 'changes_requested' }), pr(3, { review: 'approved' }), pr(4), pr(5, { review: 'none' })]
    })

    expect(result.yourMove.map((row) => [row.pr.number, row.mine, row.reason])).toEqual([
      [1, false, 'review for lucia'],
      [2, true, 'changes requested']
    ])
    expect(result.waiting.map((row) => [row.pr.number, row.mine, row.reason])).toEqual([
      [3, true, 'approved · ready to merge'],
      [4, true, 'awaiting review'],
      [5, true, 'open']
    ])
  })

  it('lists each lane by the latest update first', () => {
    const result = lanes({
      toReview: [pr(1, { updatedAt: '2026-11-01T08:00:00Z' }), pr(2, { updatedAt: '2026-11-05T08:00:00Z' })],
      mine: [
        pr(3, { review: 'changes_requested', updatedAt: '2026-11-03T08:00:00Z' }),
        pr(4, { updatedAt: '2026-11-02T08:00:00Z' }),
        pr(5, { review: 'approved', updatedAt: '2026-11-06T08:00:00Z' })
      ]
    })
    expect(result.yourMove.map((row) => row.pr.number)).toEqual([2, 3, 1])
    expect(result.waiting.map((row) => row.pr.number)).toEqual([5, 4])
  })
})

describe('isPullRequestUrl', () => {
  it('accepts only github.com pull request URLs', () => {
    expect(isPullRequestUrl('https://github.com/acme/web.site/pull/12')).toBe(true)
    expect(isPullRequestUrl('https://github.com/acme/web/pull/12/files')).toBe(false)
    expect(isPullRequestUrl('http://github.com/acme/web/pull/12')).toBe(false)
    expect(isPullRequestUrl('https://github.com.evil.example/acme/web/pull/12')).toBe(false)
    expect(isPullRequestUrl('https://github.com/acme/web/issues/12')).toBe(false)
    expect(isPullRequestUrl(12)).toBe(false)
  })

  it('refuses near misses: line breaks, other hosts, queries, fragments, non-ASCII and non-strings', () => {
    for (const url of [
      'https://github.com/acme/web/pull/12\n',
      '\nhttps://github.com/acme/web/pull/12',
      'https://github.com/acme/web/pull/12 ',
      ' https://github.com/acme/web/pull/12',
      'HTTPS://GITHUB.COM/acme/web/pull/12',
      'https://github.com:443/acme/web/pull/12',
      'https://github.com@evil.example/acme/web/pull/12',
      'https://github.com\\@evil.example/acme/web/pull/12',
      'https://github.com/acme/web/pull/12?x=1',
      'https://github.com/acme/web/pull/12#x',
      'https://github.com/acme%2fweb/x/pull/12',
      'https://github.com/ácme/web/pull/12',
      'https://github.com/acme/web/pull/١٢',
      'javascript://github.com/acme/web/pull/12',
      ''
    ]) expect(isPullRequestUrl(url), JSON.stringify(url)).toBe(false)
    for (const value of [['https://github.com/acme/web/pull/12'], { toString: () => 'https://github.com/acme/web/pull/12' }, null, undefined])
      expect(isPullRequestUrl(value)).toBe(false)
  })
})
