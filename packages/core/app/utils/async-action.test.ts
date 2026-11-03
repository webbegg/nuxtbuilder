import { describe, expect, it } from 'vitest'
import { runAsyncAction, type AsyncActionState } from './async-action'

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function state(): AsyncActionState {
  return { busy: { value: false }, error: { value: undefined } }
}

describe('runAsyncAction', () => {
  it('is busy while the action runs, and not after', async () => {
    const actionState = state()
    const action = deferred()

    const run = runAsyncAction(actionState, () => action.promise)
    expect(actionState.busy.value).toBe(true)

    action.resolve()
    await run
    expect(actionState.busy.value).toBe(false)
  })

  it('keeps the message of a failed action and stops being busy', async () => {
    const actionState = state()

    await runAsyncAction(actionState, async () => {
      throw new Error('Google cannot be reached')
    })

    expect(actionState.error.value).toBe('Google cannot be reached')
    expect(actionState.busy.value).toBe(false)
  })

  it('clears the last error when the next run starts', async () => {
    const actionState = state()
    await runAsyncAction(actionState, async () => {
      throw new Error('Could not dismiss the alert')
    })
    const action = deferred()

    const run = runAsyncAction(actionState, () => action.promise)
    expect(actionState.error.value).toBeUndefined()

    action.resolve()
    await run
    expect(actionState.error.value).toBeUndefined()
  })

  it('ignores a second run while the first is busy', async () => {
    const actionState = state()
    const first = deferred()
    let secondRan = false

    const run = runAsyncAction(actionState, () => first.promise)
    await runAsyncAction(actionState, async () => {
      secondRan = true
    })
    expect(secondRan).toBe(false)
    expect(actionState.busy.value).toBe(true)

    first.resolve()
    await run
    expect(actionState.busy.value).toBe(false)
  })

  it('runs again once the first run has finished', async () => {
    const actionState = state()
    await runAsyncAction(actionState, async () => {})
    let ranAgain = false

    await runAsyncAction(actionState, async () => {
      ranAgain = true
    })

    expect(ranAgain).toBe(true)
  })
})
