// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { highlightCode } from './highlight'

const backgroundOf = (html: string) => html.match(/<pre[^>]*background-color:\s*(#[0-9a-f]+)/i)?.[1]

describe('highlightCode', () => {
  it('highlights a known language with the theme of the color mode', async () => {
    const light = await highlightCode('const a = 1', 'ts', 'light')
    const dark = await highlightCode('const a = 1', 'ts', 'dark')

    expect(light).toContain('class="shiki github-light-default"')
    expect(backgroundOf(light!)).toBe('#ffffff')
    expect(dark).toContain('class="shiki github-dark-default"')
    expect(backgroundOf(dark!)).toBe('#0d1117')
    // Tokens are colored spans holding the code's text.
    expect(dark).toMatch(/<span style="color:#[0-9A-F]+">const<\/span>/i)
  })

  it('leaves code in an unknown language to the plain block', async () => {
    expect(await highlightCode('whatever', 'not-a-language', 'light')).toBeUndefined()
  })

  it('escapes the code it highlights', async () => {
    const html = await highlightCode('<img src=x onerror=alert(1)>', 'html', 'light')

    expect(html).not.toContain('<img')
    expect(html).not.toContain('onerror="')
  })
})
