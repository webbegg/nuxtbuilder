// What the question card keeps of the user's replies before sending them, ported from
// cclient's `QuestionCard.vue`. Pure: the card component stays thin.
import type { Question, QuestionReply } from './questions'

/** The card's reply to one question, with the typed text always present. */
export interface CardReply extends QuestionReply {
  other: string
}

/** A reply per question, nothing chosen yet. */
export const newReplies = (questions: Question[]): CardReply[] =>
  questions.map(() => ({ selected: [], other: '' }))

/**
 * `reply` with `labels` chosen: a single-choice question keeps the first label and drops typed
 * text; a multiple-choice question keeps every label and the text.
 */
export function choose(question: Question, reply: CardReply, labels: string[]): CardReply {
  if (question.multiSelect) return { selected: [...labels], other: reply.other }
  return { selected: labels.slice(0, 1), other: '' }
}

/** `reply` with `text` typed as "Other": it replaces a single-choice question's choice. */
export function typeOther(question: Question, reply: CardReply, text: string): CardReply {
  return { selected: question.multiSelect ? [...reply.selected] : [], other: text }
}

/** Whether every question has a choice or typed text that isn't blank. */
export const isAnswered = (replies: CardReply[]): boolean =>
  replies.every((reply) => reply.selected.length > 0 || reply.other.trim() !== '')
