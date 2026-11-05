import { describe, expect, it } from 'vitest'
import { countdown } from './countdown'

const START = Date.UTC(2026, 10, 5, 9, 0)
const END = START + 60 * 60_000
const SECOND = 1000
const MINUTE = 60 * SECOND

describe('google-calendar alert countdown', () => {
  it.each([
    [START - 56 * SECOND, 'The event will start in 56 seconds'],
    [START - 56 * SECOND - 400, 'The event will start in 57 seconds'],
    [START - SECOND, 'The event will start in 1 second'],
    [START - 500, 'The event will start in 1 second'],
    [START - MINUTE, 'The event will start in 60 seconds'],
    [START - MINUTE - SECOND, 'The event will start in 2 minutes'],
    [START - 5 * MINUTE, 'The event will start in 5 minutes'],
    [START, 'The event has just started'],
    [START + 59 * SECOND, 'The event has just started'],
    [START + MINUTE, 'The event started 1 minute ago'],
    [START + 12 * MINUTE + 30 * SECOND, 'The event started 12 minutes ago'],
    [END, 'The event has ended']
  ])('at %i says "%s"', (now, text) => {
    expect(countdown(START, END, now)).toBe(text)
  })
})
