import { describe, expect, it, vi } from 'vitest'
import { createPendingApprovals } from './pending-approvals'

const CHAT = 'chat-1'

/** Pending approvals whose request ids are `r1`, `r2`… and whose counts land in `counts`. */
function setup(onCountChange?: (count: number) => void) {
  let next = 0
  const counts: number[] = []
  const approvals = createPendingApprovals({
    newId: () => `r${++next}`,
    onCountChange: onCountChange ?? ((count) => void counts.push(count))
  })
  /** Asks about `toolName` with `input`, as the SDK does; resolves with the decision. */
  const ask = (
    toolName: string,
    input: Record<string, unknown> = {},
    { signal = new AbortController().signal, emit = vi.fn() } = {}
  ) =>
    approvals.canUseTool(CHAT, emit)(toolName, input, {
      signal,
      toolUseID: 'tool-1',
      requestId: 'sdk-1'
    })
  return { approvals, counts, ask }
}

describe('createPendingApprovals: the waiting count', () => {
  it('reports the count as requests start and settle', async () => {
    const { approvals, counts, ask } = setup()

    const first = ask('Bash', { command: 'ls' })
    const second = ask('Bash', { command: 'pwd' })
    approvals.decide(CHAT, 'r1', true)
    approvals.decide(CHAT, 'r2', false)
    await Promise.all([first, second])

    expect(counts).toEqual([1, 2, 1, 0])
  })

  it('reports a request the SDK aborts, and one already aborted when asked', async () => {
    const { counts, ask } = setup()
    const controller = new AbortController()

    const pending = ask('Bash', {}, { signal: controller.signal })
    controller.abort()
    await pending
    await ask('Bash', {}, { signal: AbortSignal.abort() })

    expect(counts).toEqual([1, 0, 1, 0])
  })

  it('reports a request the page could not be shown', async () => {
    const { counts, ask } = setup()
    const emit = vi.fn(() => {
      throw new Error('window closed')
    })

    await expect(ask('Bash', {}, { emit })).resolves.toMatchObject({ behavior: 'deny' })
    expect(counts).toEqual([1, 0])
  })

  it('counts nothing for a question with no valid questions, which never waits', async () => {
    const { counts, ask } = setup()

    await ask('AskUserQuestion', { questions: [] })

    expect(counts).toEqual([])
  })

  it('settles a request even when the count listener throws', async () => {
    const { approvals, ask } = setup(() => {
      throw new Error('badge failed')
    })

    const pending = ask('Bash', { command: 'ls' })
    approvals.decide(CHAT, 'r1', true)

    await expect(pending).resolves.toMatchObject({ behavior: 'allow' })
  })
})
