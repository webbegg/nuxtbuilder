import { describe, expect, it } from 'vitest'
import {
  COMPOSIO_CHANNELS,
  MAX_READ_ONLY_TOOLS,
  keyProblem,
  readOnlyToolsFromText,
  readOnlyToolsProblem,
  toolkitProblem
} from './composio'

describe('the Composio channels', () => {
  it('are the plugin\'s own', () => {
    for (const channel of Object.values(COMPOSIO_CHANNELS)) {
      expect(channel).toMatch(/^plugin:composio:[a-z][a-zA-Z0-9-]*$/)
    }
  })
})

describe('a Composio key', () => {
  it('is accepted as one word of text', () => {
    expect(keyProblem('ak_abc123')).toBeUndefined()
    expect(keyProblem('  ak_abc123  ')).toBeUndefined()
  })

  it('is refused when empty, not text, too long or holding spaces, without repeating it', () => {
    expect(keyProblem('')).toMatch(/key/)
    expect(keyProblem(7)).toMatch(/key/)
    expect(keyProblem(`ak_${'x'.repeat(300)}`)).toMatch(/long/)
    expect(keyProblem('ak_secret part')).toMatch(/key/)
    expect(keyProblem('ak_secret part')).not.toContain('secret')
  })

  it('is refused when it is a user or consumer key, which reach more than one project', () => {
    expect(keyProblem('uak_secret')).toMatch(/project API key/)
    expect(keyProblem('ck_secret')).toMatch(/project API key/)
    expect(keyProblem('uak_secret')).not.toContain('secret')
  })
})

describe('a toolkit to connect', () => {
  it('is a Composio toolkit slug', () => {
    expect(toolkitProblem('linear')).toBeUndefined()
    expect(toolkitProblem('google_calendar')).toBeUndefined()
    expect(toolkitProblem('hacker-news')).toBeUndefined()
    expect(toolkitProblem('')).toMatch(/app/)
    expect(toolkitProblem('Linear')).toMatch(/app/)
    expect(toolkitProblem('../x')).toMatch(/app/)
    expect(toolkitProblem(3)).toMatch(/app/)
    expect(toolkitProblem('a'.repeat(65))).toMatch(/app/)
  })
})

describe('the read-only tools', () => {
  it('are Composio tool slugs, at most a few hundred', () => {
    expect(readOnlyToolsProblem([])).toBeUndefined()
    expect(readOnlyToolsProblem(['LINEAR_LIST_LINEAR_ISSUES', 'GITHUB_GET_A_REPOSITORY'])).toBeUndefined()
    expect(readOnlyToolsProblem('LINEAR_LIST')).toMatch(/read-only/)
    expect(readOnlyToolsProblem(['linear list'])).toMatch(/read-only/)
    expect(readOnlyToolsProblem([4])).toMatch(/read-only/)
    expect(readOnlyToolsProblem(Array(MAX_READ_ONLY_TOOLS + 1).fill('A'))).toMatch(/read-only/)
  })

  it('are read from Settings as slugs split by commas, spaces or lines, in capitals, once each', () => {
    expect(readOnlyToolsFromText('')).toEqual([])
    expect(readOnlyToolsFromText(' linear_list_linear_issues, GITHUB_GET_A_REPOSITORY\nLINEAR_LIST_LINEAR_ISSUES ')).toEqual([
      'LINEAR_LIST_LINEAR_ISSUES',
      'GITHUB_GET_A_REPOSITORY'
    ])
  })
})
