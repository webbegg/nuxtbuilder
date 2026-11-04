import { describe, expect, it } from 'vitest'
import { isChatId, newChatId } from './chat'

describe('chat ids', () => {
  it('makes a new, valid chat id each time', () => {
    const ids = Array.from({ length: 50 }, newChatId)

    for (const id of ids) expect(isChatId(id), id).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
