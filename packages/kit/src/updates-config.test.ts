import { describe, expect, it } from 'vitest'
import { checkUpdatesConfig } from './shared'

describe('checkUpdatesConfig', () => {
  it('accepts a GitHub repository as owner/name', () => {
    for (const github of ['acme/notes', 'webbegg/nuxtbuilder', 'a-b/c.d_e']) {
      expect(() => checkUpdatesConfig({ github })).not.toThrow()
    }
  })

  // The repository goes into the API and release page addresses.
  it('refuses anything else', () => {
    for (const updates of [
      {},
      { github: '' },
      { github: 'notes' },
      { github: 'acme/notes/extra' },
      { github: '../notes' },
      { github: 'acme/..' },
      { github: 'acme/notes?x=1' },
      { github: 'https://github.com/acme/notes' },
      { github: 42 },
      null,
      'acme/notes'
    ]) {
      expect(() => checkUpdatesConfig(updates), JSON.stringify(updates)).toThrow(/desktop\.updates/)
    }
  })
})
