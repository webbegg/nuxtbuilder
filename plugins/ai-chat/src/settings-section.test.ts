import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const section = readFileSync(
  new URL('./runtime/settings/SettingsPage.vue', import.meta.url),
  'utf8'
)
const template = section.slice(section.indexOf('<template>'))

const servers = readFileSync(
  new URL('./runtime/settings/RemoteServersCard.vue', import.meta.url),
  'utf8'
)
const serversTemplate = servers.slice(servers.indexOf('<template>')).replace(/\s+/g, ' ')

describe('ai-chat Settings section', () => {
  it('says that the chat history is stored unencrypted', () => {
    expect(template).toMatch(/history[^<]*\bunencrypted\b/i)
  })

  it('shows the remote MCP servers', () => {
    expect(template).toContain('<RemoteServersCard />')
  })

  it('says that remote tools ask first and that their data goes through the server\'s owner', () => {
    expect(serversTemplate).toMatch(/asks you before each tool call/)
    expect(serversTemplate).toMatch(/goes through the server's owner/)
    expect(serversTemplate).toMatch(/The URL and the header values are stored encrypted/)
  })
})
