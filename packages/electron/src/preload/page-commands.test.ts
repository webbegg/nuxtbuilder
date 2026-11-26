import { describe, expect, it, vi } from 'vitest'
import * as main from '../main/page-commands'
import { createPageCommandBridge, PRELOAD_COMMAND_CHANNELS } from './page-commands'

type Listener = (event: unknown, ...args: unknown[]) => void

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- a test fixture
function fakeIpc() {
  const listeners = new Map<string, Listener>()
  const invoke = vi.fn<(channel: string, ...args: unknown[]) => Promise<unknown>>(
    async () => undefined
  )
  const bridge = createPageCommandBridge({
    on: (channel, listener) => void listeners.set(channel, listener),
    invoke
  })
  /** The host asks the page to run `request`; resolves once the page answered. */
  const ask = async (request: unknown): Promise<void> => {
    listeners.get(main.RUN_COMMAND_CHANNEL)!({}, request)
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(main.COMMAND_DONE_CHANNEL, expect.anything())
    )
  }
  return { bridge, invoke, ask, listeners }
}

describe('the page command bridge', () => {
  it('uses the host’s channels', () => {
    expect(PRELOAD_COMMAND_CHANNELS).toEqual({
      set: main.SET_COMMANDS_CHANNEL,
      run: main.RUN_COMMAND_CHANNEL,
      done: main.COMMAND_DONE_CHANNEL
    })
  })

  it('sends the page’s commands to the host', async () => {
    const { bridge, invoke } = fakeIpc()
    await bridge.setCommands([{ id: 'tasks.new', label: 'New task' }])
    expect(invoke).toHaveBeenCalledWith(main.SET_COMMANDS_CHANNEL, [
      { id: 'tasks.new', label: 'New task' }
    ])
  })

  it('runs a command through the page’s listener and answers the host, without the request id', async () => {
    const { bridge, invoke, ask } = fakeIpc()
    const listener = vi.fn(async () => {})
    bridge.onRunCommand(listener)
    await ask({ requestId: 'r1', id: 'tasks.new' })
    expect(listener).toHaveBeenCalledExactlyOnceWith('tasks.new')
    expect(invoke).toHaveBeenCalledWith(main.COMMAND_DONE_CHANNEL, { requestId: 'r1' })
  })

  it('answers the error a command throws', async () => {
    const { bridge, invoke, ask } = fakeIpc()
    bridge.onRunCommand(() => {
      throw new Error('No form here.')
    })
    await ask({ requestId: 'r1', id: 'tasks.new' })
    expect(invoke).toHaveBeenCalledWith(main.COMMAND_DONE_CHANNEL, {
      requestId: 'r1',
      error: 'No form here.'
    })
  })

  it('answers that the page runs no commands when nothing listens, or no longer does', async () => {
    const { bridge, invoke, ask } = fakeIpc()
    const stop = bridge.onRunCommand(vi.fn())
    stop()
    await ask({ requestId: 'r1', id: 'tasks.new' })
    expect(invoke).toHaveBeenCalledWith(main.COMMAND_DONE_CHANNEL, {
      requestId: 'r1',
      error: 'The page runs no commands.'
    })
  })

  it('drops an answer the host refuses, such as from a closing window, without an unhandled rejection', async () => {
    const { bridge, invoke, ask } = fakeIpc()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    invoke.mockRejectedValue(new Error('Untrusted IPC sender'))
    bridge.onRunCommand(vi.fn())
    await ask({ requestId: 'r1', id: 'tasks.new' })
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce())
    warn.mockRestore()
  })

  it('ignores a malformed request', () => {
    const { bridge, invoke, listeners } = fakeIpc()
    const listener = vi.fn()
    bridge.onRunCommand(listener)
    for (const request of [null, 'tasks.new', { requestId: 'r1' }, { requestId: 1, id: 'x' }]) {
      listeners.get(main.RUN_COMMAND_CHANNEL)!({}, request)
    }
    expect(listener).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  })
})
