// Approvals in a linked chat: Claude asks before each action its access mode doesn't allow,
// and asks the user questions (its AskUserQuestion tool). The channels, the events and the
// checks of what the page answers, shared by the main module and the chat page, so it stays
// free of Nuxt, Node and Electron imports.
import { isChatId } from './chat'
import type { Question, QuestionReply } from './questions'

export const APPROVAL_CHANNELS = {
  /** Allows or denies a pending action (`ApprovalDecision`); dismisses a question when denied. */
  approve: 'plugin:ai-chat:approve',
  /** Answers a pending question (`QuestionAnswer`). */
  answer: 'plugin:ai-chat:answer'
} as const

/** An action Claude asks to take, shown as an approval card. */
export interface ApprovalRequestEvent {
  type: 'approval-request'
  requestId: string
  /** The tool call the action is. */
  toolUseId: string
  toolName: string
  input: Record<string, unknown>
  /** The SDK's own sentence for the request, such as "Claude wants to read foo.txt". */
  title?: string
}

/** Questions Claude asks, shown as a question card. */
export interface QuestionRequestEvent {
  type: 'question-request'
  requestId: string
  toolUseId: string
  questions: Question[]
}

/** An approval or question settled: allowed (or answered), or denied (or dismissed). */
export interface ApprovalResolvedEvent {
  type: 'approval-resolved'
  requestId: string
  allow: boolean
}

export type ApprovalEvent = ApprovalRequestEvent | QuestionRequestEvent | ApprovalResolvedEvent

/** What `approve` takes. */
export interface ApprovalDecision {
  chatId: string
  requestId: string
  allow: boolean
}

/** What `answer` takes: a reply per question, in order. */
export interface QuestionAnswer {
  chatId: string
  requestId: string
  replies: QuestionReply[]
}

/** Whether `value` is a request id: 1 to 64 letters, digits or `-` (the main module's UUIDs). */
export const isRequestId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(value)

/** Why `value` doesn't name a chat and a request, or `undefined` when it does. */
function requestProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return 'The chat id is invalid.'
  const { chatId, requestId } = value as Record<string, unknown>
  if (!isChatId(chatId)) return 'The chat id is invalid.'
  if (!isRequestId(requestId)) return 'The request id is invalid.'
  return undefined
}

/** Why `value` is not an `ApprovalDecision`, or `undefined` when it is. */
export function approvalDecisionProblem(value: unknown): string | undefined {
  const problem = requestProblem(value)
  if (problem !== undefined) return problem
  if (typeof (value as Record<string, unknown>).allow !== 'boolean') {
    return 'Allow must be true or false.'
  }
  return undefined
}

/**
 * Why `value` is not a `QuestionAnswer`, or `undefined` when it is (the replies themselves are
 * checked against the question).
 */
export const questionAnswerProblem = (value: unknown): string | undefined => requestProblem(value)

/** The card's heading: the SDK's sentence when it gave one, else the tool's name. */
export const approvalTitle = ({ toolName, title }: Pick<ApprovalRequestEvent, 'toolName' | 'title'>): string =>
  title || `Claude wants to use ${toolName}`

/**
 * What the approval card shows of the action: the command a `Bash` call runs, the file and
 * replaced text of an `Edit`, the file and content of a `Write`, or else the input as JSON.
 */
export function approvalDetail(toolName: string, input: Record<string, unknown>): string {
  const { command, file_path: file, old_string: before, new_string: after, content } = input
  if (toolName === 'Bash' && typeof command === 'string') return command
  if (
    toolName === 'Edit' &&
    typeof file === 'string' &&
    typeof before === 'string' &&
    typeof after === 'string'
  ) {
    const scope = input.replace_all === true ? ' (every occurrence)' : ''
    return `${file}${scope}\n\n- ${before}\n+ ${after}`
  }
  if (toolName === 'Write' && typeof file === 'string' && typeof content === 'string') {
    return `${file}\n\n${content}`
  }
  return JSON.stringify(input, null, 2)
}
