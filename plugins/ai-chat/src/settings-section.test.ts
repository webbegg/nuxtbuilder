import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const section = readFileSync(
  new URL('./runtime/settings/GeneralSection.vue', import.meta.url),
  'utf8'
)
const template = section.slice(section.indexOf('<template>'))

describe('ai-chat Settings section', () => {
  it('says that the chat history is stored unencrypted', () => {
    expect(template).toMatch(/history[^<]*\bunencrypted\b/i)
  })
})
