// @vitest-environment jsdom
import { createHighlighterCore } from 'shiki/core'
import { expect, it, vi } from 'vitest'
import { highlightCode } from './highlight'

vi.mock('shiki/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('shiki/core')>()
  return { ...actual, createHighlighterCore: vi.fn(actual.createHighlighterCore) }
})

it('starts Shiki again for the next block when it failed to start', async () => {
  vi.mocked(createHighlighterCore).mockRejectedValueOnce(new Error('no start'))

  await expect(highlightCode('const a = 1', 'ts')).rejects.toThrow('no start')
  expect(await highlightCode('const a = 1', 'ts')).toContain('<pre')
})
