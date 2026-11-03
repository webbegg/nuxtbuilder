// Claude's AskUserQuestion tool: what the question card shows, and the answers it returns.
// Ported from cclient's `src/main/questions.js`. Pure: the chat page shares the types.

/** One option of a question. */
export interface QuestionOption {
  label: string
  description: string
}

/** One question, as the card shows it. */
export interface Question {
  question: string
  header: string
  multiSelect: boolean
  options: QuestionOption[]
}

/** The card's reply to one question: the labels chosen, and free text typed as "Other". */
export interface QuestionReply {
  selected: string[]
  other?: string
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined

/**
 * The questions of an AskUserQuestion `input`, as the card shows them (option previews are not
 * rendered); malformed questions and options are dropped.
 */
export function toQuestions(input: unknown): Question[] {
  const questions = field(input, 'questions')
  if (!Array.isArray(questions)) return []
  return questions.flatMap((entry: unknown): Question[] => {
    const question = text(field(entry, 'question'))
    const options = field(entry, 'options')
    if (!question || !Array.isArray(options)) return []
    return [
      {
        question,
        header: text(field(entry, 'header')),
        multiSelect: field(entry, 'multiSelect') === true,
        options: options
          .filter((option: unknown) => text(field(option, 'label')))
          .map((option: unknown) => ({
            label: text(field(option, 'label')),
            description: text(field(option, 'description'))
          }))
      }
    ]
  })
}

/**
 * The answers to `questions`, from `replies` (`QuestionReply` per question, in order), keyed
 * by question text: listed labels keep the option order (one only for a single-select
 * question), unknown labels are ignored, and free text goes last. Throws when a question is
 * left without an answer.
 */
export function toAnswers(questions: readonly Question[], replies: unknown): Record<string, string> {
  const answers = questions.map((question, index): [string, string] => {
    const reply = Array.isArray(replies) ? (replies[index] as unknown) : undefined
    const chosen = field(reply, 'selected')
    const selected: unknown[] = Array.isArray(chosen) ? chosen : []
    const labels = question.options
      .map((option) => option.label)
      .filter((label) => selected.includes(label))
    const parts = question.multiSelect ? labels : labels.slice(0, 1)
    const other = text(field(reply, 'other')).trim()
    if (other) parts.push(other)
    if (parts.length === 0) throw new Error('Answer every question.')
    return [question.question, parts.join(', ')]
  })
  // fromEntries defines own properties, so a question text like "__proto__" keeps its answer.
  return Object.fromEntries(answers)
}
