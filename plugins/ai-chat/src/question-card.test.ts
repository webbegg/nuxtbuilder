// What cclient's `QuestionCard.vue` did with the user's replies before sending them.
import { describe, expect, it } from 'vitest'
import { choose, isAnswered, newReplies, typeOther } from './question-card'
import type { Question } from './questions'

const single: Question = {
  question: 'Which library?',
  header: 'Library',
  multiSelect: false,
  options: [
    { label: 'date-fns', description: '' },
    { label: 'Luxon', description: '' }
  ]
}
const multi: Question = { ...single, question: 'Which features?', multiSelect: true }

describe('question card replies', () => {
  it('starts with nothing chosen, so no question is answered', () => {
    const replies = newReplies([single, multi])
    expect(replies).toEqual([
      { selected: [], other: '' },
      { selected: [], other: '' }
    ])
    expect(isAnswered(replies)).toBe(false)
  })

  it('keeps one choice in a single-choice question, replacing typed text', () => {
    const reply = typeOther(single, { selected: [], other: '' }, 'Temporal')
    expect(choose(single, reply, ['Luxon'])).toEqual({ selected: ['Luxon'], other: '' })
    expect(choose(single, reply, ['Luxon', 'date-fns'])).toEqual({ selected: ['Luxon'], other: '' })
  })

  it('replaces the choice of a single-choice question with typed text', () => {
    expect(typeOther(single, { selected: ['Luxon'], other: '' }, 'Temporal')).toEqual({
      selected: [],
      other: 'Temporal'
    })
  })

  it('keeps every choice of a multiple-choice question, with typed text', () => {
    const reply = choose(multi, { selected: [], other: 'more' }, ['Luxon', 'date-fns'])
    expect(reply).toEqual({ selected: ['Luxon', 'date-fns'], other: 'more' })
    expect(typeOther(multi, reply, 'zones')).toEqual({
      selected: ['Luxon', 'date-fns'],
      other: 'zones'
    })
  })

  it('counts a question answered by a choice or by text that is not blank', () => {
    expect(isAnswered([{ selected: ['Luxon'], other: '' }, { selected: [], other: 'x' }])).toBe(true)
    expect(isAnswered([{ selected: ['Luxon'], other: '' }, { selected: [], other: '  ' }])).toBe(
      false
    )
  })
})
