// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { highlightCode } from './highlight'

describe('highlightCode', () => {
  it("colors code with the theme's variables, so it follows the theme and the color mode", async () => {
    // The first highlight compiles the grammar within Shiki's 500 ms per-line time limit, which
    // a loaded machine can run out of (the rest of the line is then one token): check the second.
    await highlightCode('const a = 1 // one', 'ts')
    const html = (await highlightCode('const a = 1 // one', 'ts'))!

    expect(html).toMatch(/<pre[^>]*background-color:\s*var\(--ai-chat-code-background, var\(--ui-bg-elevated\)\)/)
    expect(html).toMatch(/<span style="color:\s*var\(--ai-chat-code-token-keyword, var\(--ui-primary\)\)">const<\/span>/)
    expect(html).toContain('var(--ui-text-muted)')
    // No color of its own.
    expect(html).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i)
  })

  it('leaves code in an unknown language to the plain block', async () => {
    expect(await highlightCode('whatever', 'not-a-language')).toBeUndefined()
  })

  it('leaves a block over 2,000 lines to the plain block, which coloring would freeze the chat on', async () => {
    expect(await highlightCode(Array(2001).fill('a').join('\n'), 'ts')).toBeUndefined()
  })

  it('colors a block of 2,000 lines', async () => {
    expect(await highlightCode(Array(2000).fill('a').join('\n'), 'ts')).toContain('<pre')
  })

  it('escapes the code it highlights', async () => {
    const html = await highlightCode('<img src=x onerror=alert(1)>', 'html')

    expect(html).not.toContain('<img')
    expect(html).not.toContain('onerror="')
  })
})
