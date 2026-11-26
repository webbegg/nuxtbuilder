// The approvals and questions a chat's turns are waiting on, in the main process (a linked chat's
// Claude Code tools, and the app's actions that change something): each
// tool call the SDK asks about (`canUseTool`) waits here until the user allows or denies it,
// answers or dismisses the question, or the turn stops. Each settles exactly once.
import { randomUUID } from 'node:crypto'
import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import type { ApprovalEvent } from './approval'
import { toAnswers, toQuestions, type Question } from './questions'

/** The tool Claude asks the user questions with. */
const QUESTION_TOOL = 'AskUserQuestion'

const DENIED = 'The user denied this action.'
const DISMISSED = 'The user dismissed the question without answering.'
const STOPPED = 'The user stopped the reply.'
const NOT_WAITING = 'This request is no longer waiting for an answer.'
const NOT_SHOWN = 'The approval could not be shown to the user.'

/** One request a turn waits on. */
interface Pending {
  chatId: string
  input: Record<string, unknown>
  /** Set for a question: what the card shows. */
  questions?: Question[]
  resolve: (result: PermissionResult) => void
  emit: (event: ApprovalEvent) => void
  /** Stops listening to the SDK's abort signal. */
  release: () => void
}

export type PendingApprovals = ReturnType<typeof createPendingApprovals>

export function createPendingApprovals({
  newId = randomUUID,
  onCountChange = () => {}
}: {
  newId?: () => string
  /** Called with how many requests wait whenever one starts or settles, such as for a badge. */
  onCountChange?: (count: number) => void
} = {}) {
  const pending = new Map<string, Pending>()

  // Never in the way of a request: one the listener fails on still waits and settles.
  const reportCount = (): void => {
    try {
      onCountChange(pending.size)
    } catch {
      // Only the count is out of date until the next change.
    }
  }

  /** Settles `requestId` with `result`; does nothing once it has settled. */
  function settle(requestId: string, result: PermissionResult): void {
    const request = pending.get(requestId)
    if (!request) return
    pending.delete(requestId)
    request.release()
    request.resolve(result)
    reportCount()
    try {
      request.emit({ type: 'approval-resolved', requestId, allow: result.behavior === 'allow' })
    } catch {
      // The request is settled all the same: the page only stops showing it.
    }
  }

  /** The request `requestId` of `chatId`; throws when that chat isn't waiting on it. */
  function waiting(chatId: string, requestId: string): Pending {
    const request = pending.get(requestId)
    if (!request || request.chatId !== chatId) throw new Error(NOT_WAITING)
    return request
  }

  /** Denies every request `matches` selects, as stopped. */
  function denyWhere(matches: (request: Pending) => boolean): void {
    for (const [requestId, request] of [...pending]) {
      if (matches(request)) settle(requestId, { behavior: 'deny', message: STOPPED })
    }
  }

  return {
    /**
     * The SDK's `canUseTool` for a turn of `chatId`: each call pushes an approval or question
     * request with `emit` and waits until it settles. The SDK aborting the call denies it, and
     * so does `emit` failing.
     */
    canUseTool(chatId: string, emit: (event: ApprovalEvent) => void): CanUseTool {
      return (toolName, input, { signal, toolUseID, title }) =>
        new Promise<PermissionResult>((resolve) => {
          const questions = toolName === QUESTION_TOOL ? toQuestions(input) : undefined
          if (questions?.length === 0) {
            resolve({ behavior: 'deny', message: 'The question had no valid questions to show.' })
            return
          }
          const requestId = newId()
          const onAbort = () => settle(requestId, { behavior: 'deny', message: STOPPED })
          pending.set(requestId, {
            chatId,
            input,
            questions,
            resolve,
            emit,
            release: () => signal.removeEventListener('abort', onAbort)
          })
          reportCount()
          try {
            if (questions) {
              emit({ type: 'question-request', requestId, toolUseId: toolUseID, questions })
            } else {
              emit({
                type: 'approval-request',
                requestId,
                toolUseId: toolUseID,
                toolName,
                input,
                ...(title !== undefined && { title })
              })
            }
          } catch {
            // The user can't answer what the page never showed.
            settle(requestId, { behavior: 'deny', message: NOT_SHOWN })
            return
          }
          if (signal.aborted) onAbort()
          else signal.addEventListener('abort', onAbort, { once: true })
        })
    },

    /**
     * Allows or denies the action `requestId` of `chatId`; denying a question dismisses it.
     * Throws when the chat isn't waiting on it, or to allow a question (it needs answers).
     */
    decide(chatId: string, requestId: string, allow: boolean): void {
      const request = waiting(chatId, requestId)
      if (request.questions) {
        if (allow) throw new Error('A question is allowed with its answers only.')
        settle(requestId, { behavior: 'deny', message: DISMISSED })
        return
      }
      settle(
        requestId,
        allow
          ? { behavior: 'allow', updatedInput: request.input }
          : { behavior: 'deny', message: DENIED }
      )
    },

    /**
     * Answers the question `requestId` of `chatId` with `replies` (see `toAnswers`). Throws when
     * the chat isn't waiting on that question, or a question is left without an answer.
     */
    answer(chatId: string, requestId: string, replies: unknown): void {
      const request = waiting(chatId, requestId)
      if (!request.questions) throw new Error(NOT_WAITING)
      const answers = toAnswers(request.questions, replies)
      settle(requestId, { behavior: 'allow', updatedInput: { ...request.input, answers } })
    },

    /** Denies every request of `chatId`, as when its reply is stopped. */
    denyChat(chatId: string): void {
      denyWhere((request) => request.chatId === chatId)
    },

    /** Denies every request of every chat. */
    denyAll(): void {
      denyWhere(() => true)
    }
  }
}
