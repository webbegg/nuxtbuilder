import { describe, expect, it } from 'vitest'
import {
  MAX_WATCHED_REPOSITORIES,
  accountFrom,
  isRepositoryName,
  notificationSettingsProblem,
  parseNotificationSettings,
  repositoriesFrom,
  watchedPullRequestsFrom,
  watchedPullRequestsQuery,
  watchedSearches
} from './github'

const watched = (repo: string, newPullRequests = true, reviewRequests = true) => ({ repo, newPullRequests, reviewRequests })

describe('github notification settings', () => {
  it('reads nothing saved, or anything unreadable, as the switch off and no repositories', () => {
    for (const value of [undefined, null, 'on', { newPullRequests: 'yes', repositories: 'acme/web' }]) {
      expect(parseNotificationSettings(value)).toEqual({ newPullRequests: false, repositories: [] })
    }
  })

  it('keeps the readable repositories of saved settings, dropping the others', () => {
    expect(
      parseNotificationSettings({
        newPullRequests: true,
        repositories: [watched('acme/web'), { repo: 'not a repo' }, watched('acme/api', false, true)]
      })
    ).toEqual({ newPullRequests: true, repositories: [watched('acme/web'), watched('acme/api', false, true)] })
  })

  it('names what is wrong with settings that cannot be saved', () => {
    expect(notificationSettingsProblem({ newPullRequests: true, repositories: [watched('acme/web')] })).toBeUndefined()
    expect(notificationSettingsProblem('on')).toBe('The notification settings must be an object.')
    expect(notificationSettingsProblem({ newPullRequests: 1, repositories: [] })).toBe(
      'The new pull requests switch must be true or false.'
    )
    expect(notificationSettingsProblem({ newPullRequests: true, repositories: {} })).toBe('The repositories must be a list.')
    expect(notificationSettingsProblem({ newPullRequests: true, repositories: [{ repo: 'acme/web' }] })).toBe(
      'Each repository must be owner/name, with New PRs and Review requests set to true or false.'
    )
    expect(notificationSettingsProblem({ newPullRequests: true, repositories: [watched('acme/web'), watched('acme/web')] })).toBe(
      'The repository acme/web is listed twice.'
    )
    const many = Array.from({ length: MAX_WATCHED_REPOSITORIES + 1 }, (_, index) => watched(`acme/repo-${index}`))
    expect(notificationSettingsProblem({ newPullRequests: true, repositories: many })).toBe(
      `There can be at most ${MAX_WATCHED_REPOSITORIES} repositories.`
    )
  })

  it('accepts only owner/name repository names', () => {
    expect(['acme/web', 'my-org/web.site', 'a_b/c-d'].every(isRepositoryName)).toBe(true)
    expect(['acme', 'acme/web/extra', 'acme/we"b', 'acme/ web', '', 3].some(isRepositoryName)).toBe(false)
  })
})

describe('github watched searches', () => {
  it('lists one search per checked box while the switch is on, none while it is off', () => {
    const settings = { newPullRequests: true, repositories: [watched('acme/web'), watched('acme/api', false, true), watched('acme/old', false, false)] }
    expect(watchedSearches(settings)).toEqual([
      { id: 'acme/web#new', repo: 'acme/web', kind: 'new' },
      { id: 'acme/web#review', repo: 'acme/web', kind: 'review' },
      { id: 'acme/api#review', repo: 'acme/api', kind: 'review' }
    ])
    expect(watchedSearches({ ...settings, newPullRequests: false })).toEqual([])
  })

  it('asks for every search in one GraphQL query, others’ new pull requests and review requests of the user', () => {
    const query = watchedPullRequestsQuery([
      { id: 'acme/web#new', repo: 'acme/web', kind: 'new' },
      { id: 'acme/web#review', repo: 'acme/web', kind: 'review' }
    ])
    expect(query).toContain('s0: search(type: ISSUE, first: 20, query: "is:pr is:open archived:false -author:@me repo:acme/web sort:created-desc")')
    expect(query).toContain('s1: search(type: ISSUE, first: 20, query: "is:pr is:open archived:false review-requested:@me repo:acme/web sort:updated-desc")')
  })

  it('reads each search of the answer back by its id', () => {
    const searches = [
      { id: 'acme/web#new', repo: 'acme/web', kind: 'new' as const },
      { id: 'acme/api#review', repo: 'acme/api', kind: 'review' as const }
    ]
    const node = (number: number, repo: string) => ({
      number,
      title: `PR ${number}`,
      url: `https://github.com/${repo}/pull/${number}`,
      updatedAt: '2026-11-06T08:00:00Z',
      repository: { nameWithOwner: repo },
      author: { login: 'dana' }
    })
    const found = watchedPullRequestsFrom({ data: { s0: { nodes: [node(1, 'acme/web')] }, s1: { nodes: [] } } }, searches)
    expect(found.map(({ search, pullRequests }) => [search.id, pullRequests.map((pr) => pr.number)])).toEqual([
      ['acme/web#new', [1]],
      ['acme/api#review', []]
    ])
  })
})

describe('github account and repositories', () => {
  it('reads the login of `gh api user`', () => {
    expect(accountFrom({ login: 'mjuan' })).toEqual({ status: 'signed-in', login: 'mjuan' })
    expect(accountFrom({})).toBeUndefined()
  })

  it('reads the repositories the account can see, malformed ones skipped', () => {
    const answer = {
      data: {
        viewer: {
          repositories: {
            nodes: [{ nameWithOwner: 'acme/web', description: 'The site' }, { nameWithOwner: 'acme/api', description: null }, {}]
          }
        }
      }
    }
    expect(repositoriesFrom(answer)).toEqual([
      { name: 'acme/web', description: 'The site' },
      { name: 'acme/api', description: '' }
    ])
  })
})
