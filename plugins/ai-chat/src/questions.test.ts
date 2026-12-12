// The question card's questions and the answers it returns.
import { describe, expect, it } from 'vitest'
import { toAnswers, toQuestions } from './questions'

const input = {
  questions: [
    {
      question: 'Which library?',
      header: 'Library',
      multiSelect: false,
      options: [
        { label: 'date-fns', description: 'Small and modular', preview: '<b>x</b>' },
        { label: 'Luxon', description: 'Time zones built in' }
      ]
    },
    {
      question: 'Which features?',
      header: 'Features',
      multiSelect: true,
      options: [
        { label: 'Parsing', description: 'Read dates' },
        { label: 'Formatting', description: 'Print dates' },
        { label: 'Zones', description: 'Convert zones' }
      ]
    }
  ]
}

describe('toQuestions', () => {
  it('keeps what the card shows and drops malformed questions', () => {
    expect(toQuestions(input)).toEqual([
      {
        question: 'Which library?',
        header: 'Library',
        multiSelect: false,
        options: [
          { label: 'date-fns', description: 'Small and modular' },
          { label: 'Luxon', description: 'Time zones built in' }
        ]
      },
      {
        question: 'Which features?',
        header: 'Features',
        multiSelect: true,
        options: [
          { label: 'Parsing', description: 'Read dates' },
          { label: 'Formatting', description: 'Print dates' },
          { label: 'Zones', description: 'Convert zones' }
        ]
      }
    ])
    expect(toQuestions({ questions: [{ header: 'x' }, null] })).toEqual([])
    expect(toQuestions(null)).toEqual([])
  })
})

describe('toAnswers', () => {
  it('maps replies to answers keyed by question text', () => {
    const questions = toQuestions(input)
    expect(
      toAnswers(questions, [
        { selected: ['Luxon'], other: '' },
        { selected: ['Zones', 'Parsing'], other: '  plus durations ' }
      ])
    ).toEqual({ 'Which library?': 'Luxon', 'Which features?': 'Parsing, Zones, plus durations' })
    expect(
      toAnswers(questions, [{ selected: [], other: 'Temporal' }, { selected: ['Formatting'] }])
    ).toEqual({ 'Which library?': 'Temporal', 'Which features?': 'Formatting' })
  })

  it('keeps one choice for a single-select question and ignores unknown labels', () => {
    const questions = toQuestions(input)
    expect(
      toAnswers(questions, [
        { selected: ['Luxon', 'date-fns', 'Moment'] },
        { selected: ['Parsing', 'Parsing', 'toString'] }
      ])
    ).toEqual({ 'Which library?': 'date-fns', 'Which features?': 'Parsing' })
  })

  it('keeps an answer whose question text is a prototype key', () => {
    const questions = toQuestions({
      questions: [{ question: '__proto__', header: '', options: [{ label: 'A', description: '' }] }]
    })
    const answers = toAnswers(questions, [{ selected: ['A'] }])
    expect(Object.entries(answers)).toEqual([['__proto__', 'A']])
    expect(JSON.stringify(answers)).toBe('{"__proto__":"A"}')
  })

  it.each([
    ['a missing reply', [{ selected: ['Luxon'] }]],
    ['unknown labels and blank text', [{ selected: ['Moment'] }, { other: ' ' }]],
    ['no replies', null],
    ['replies that are not a list', { 0: { selected: ['Luxon'] } }],
    ['a reply that is not an object', ['Luxon', 'Parsing']]
  ])('rejects %s', (_name, replies) => {
    expect(() => toAnswers(toQuestions(input), replies)).toThrow('Answer every question.')
  })
})
