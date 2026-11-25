// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createMarkdownRenderer, renderMarkdown, sanitizeHtml } from './markdown'

describe('renderMarkdown', () => {
  it('renders GitHub-flavored markdown with line breaks, one block per top-level element', () => {
    expect(renderMarkdown('**Hi**\nthere\n\n- one\n- ~~two~~')).toEqual([
      { kind: 'html', html: '<p><strong>Hi</strong><br>there</p>\n' },
      { kind: 'html', html: '<ul>\n<li>one</li>\n<li><del>two</del></li>\n</ul>\n' }
    ])
  })

  // marked ends a raw HTML block at a blank line: split up, the wrapper would lose its content.
  it('keeps raw HTML that spans blank lines in one block, with what it wraps', () => {
    const blocks = renderMarkdown('Intro\n\n<details>\n<summary>More</summary>\n\nbody\n\n</details>\n\n```ts\na\n```')

    expect(blocks).toEqual([
      { kind: 'html', html: expect.stringMatching(/^<p>Intro<\/p>\n<details>\s*<summary>More<\/summary>\s*<p>body<\/p>\s*<\/details>/) },
      { kind: 'code', code: 'a', lang: 'ts' }
    ])
  })

  it('drops a script or style block that spans blank lines with its text', () => {
    const html = renderMarkdown('<script>\n\nalert(1)\n\n</script>\n\n<style>\n\nbody { display: none }\n\n</style>')
      .map(block => (block.kind === 'html' ? block.html : ''))
      .join('')

    expect(html).not.toMatch(/<script|<style|alert|display/)
  })

  it('renders nothing for a text of link definitions only', () => {
    expect(renderMarkdown('[d]: https://example.com')).toEqual([])
  })

  it('resolves a reference link whose definition comes later', () => {
    expect(renderMarkdown('See [docs][d].\n\n[d]: https://example.com')).toEqual([
      {
        kind: 'html',
        html: '<p>See <a href="https://example.com" target="_blank" rel="noopener noreferrer">docs</a>.</p>\n'
      }
    ])
  })

  it('splits top-level code blocks out, with their language', () => {
    const text = 'Run:\n\n```TS title="a.ts"\nconst a = 1\n```\n\n    plain()\n\nDone.'

    expect(renderMarkdown(text)).toEqual([
      { kind: 'html', html: '<p>Run:</p>\n' },
      { kind: 'code', code: 'const a = 1', lang: 'ts' },
      { kind: 'code', code: 'plain()' },
      { kind: 'html', html: '<p>Done.</p>\n' }
    ])
  })

  it('drops scripts and event handlers', () => {
    const [block] = renderMarkdown('<b onmouseover="alert(1)">Hi</b><script>alert(2)</script>')

    expect(block).toEqual({ kind: 'html', html: '<p><b>Hi</b></p>\n' })
  })

  // A remote image would load on its own, and its address could carry data out of the chat.
  it('shows a web image as a link to it, named by its alt text', () => {
    const [block] = renderMarkdown('![chart](https://example.com/c.png?d=1&e=2)')

    expect(block).toEqual({
      kind: 'html',
      html:
        '<p><a href="https://example.com/c.png?d=1&amp;e=2" rel="noopener noreferrer" target="_blank">' +
        'chart</a></p>\n'
    })
  })

  it('names a web image link by its address when the image has no alt text', () => {
    const [block] = renderMarkdown('<img src="http://example.com/c.png" onerror="alert(1)">')

    expect(block).toEqual({
      kind: 'html',
      html:
        '<a href="http://example.com/c.png" rel="noopener noreferrer" target="_blank">' +
        'http://example.com/c.png</a>'
    })
  })

  it('keeps only the alt text of a web image inside a link, so the link stays one', () => {
    const [block] = renderMarkdown('[![logo](https://example.com/l.png)](https://example.com)')

    expect(block).toEqual({
      kind: 'html',
      html: '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">logo</a></p>\n'
    })
  })

  it('keeps only the alt text of an image that is not on the web', () => {
    const [block] = renderMarkdown(
      '![local](file:///etc/hosts) ![inline](data:image/png;base64,AAAA) ![](x.png)'
    )

    expect(block).toEqual({ kind: 'html', html: '<p>local inline </p>\n' })
  })

  it('drops the other elements and attributes that would load from the web', () => {
    const [block] = renderMarkdown(
      '<svg><image href="https://e.com/a.png"/><filter><feImage href="https://e.com/b.png"/></filter></svg>' +
        '<video poster="https://e.com/c.png" src="https://e.com/d.mp4"><source src="https://e.com/e.mp4">' +
        '<track src="https://e.com/f.vtt">no video</video><audio src="https://e.com/g.mp3">no audio</audio>' +
        '<table background="https://e.com/h.png"><tr><td background="https://e.com/i.png">cell</td></tr></table>'
    )

    expect(block).toEqual({ kind: 'html', html: expect.not.stringContaining('e.com') })
    expect(block).toEqual({ kind: 'html', html: expect.stringContaining('cell') })
  })

  it('keeps no image inside a template either', () => {
    const [block] = renderMarkdown('<template><img src="https://example.com/t.png"></template>')

    expect(block).toEqual({ kind: 'html', html: expect.not.stringContaining('<img') })
  })

  it('keeps the text of elements whose is attribute it drops', () => {
    const [block] = renderMarkdown('<b is="x-foo">custom</b> <p is="fancy">para</p>')

    expect(block).toEqual({
      kind: 'html',
      html: '<p><b is="">custom</b> </p><p is="">para</p><p></p>\n'
    })
  })

  it('drops styles, which could restyle or cover the app', () => {
    const [block] = renderMarkdown(
      '<style>body { display: none }</style><p style="position: fixed; inset: 0">Hi</p>'
    )

    expect(block).toEqual({ kind: 'html', html: '<p>Hi</p>' })
  })

  it('drops forms and their fields, which could ask for the API key, keeping their text', () => {
    const [block] = renderMarkdown(
      '<form action="https://example.com"><input name="key"><textarea></textarea>' +
        '<select><option>a</option></select><button>Send</button></form>'
    )

    expect(block).toEqual({ kind: 'html', html: 'aSend' })
  })

  // The host's window-open handler sends `target="_blank"` http(s) links to the system browser.
  it('opens web links in a new window, which the host sends to the system browser', () => {
    const [block] = renderMarkdown('[docs](https://example.com/a) and <http://example.com>')

    expect(block).toEqual({
      kind: 'html',
      html:
        '<p><a href="https://example.com/a" target="_blank" rel="noopener noreferrer">docs</a> and ' +
        '<a href="http://example.com" target="_blank" rel="noopener noreferrer">http://example.com</a></p>\n'
    })
  })

  it('keeps the text of links that are not web links, which would navigate the app window', () => {
    const [block] = renderMarkdown('[home](/settings) [mail](mailto:a@b.c) [x](javascript:alert(1))')

    expect(block).toEqual({ kind: 'html', html: '<p><a>home</a> <a>mail</a> <a>x</a></p>\n' })
  })
})

// A streamed reply grows at its end: the blocks before it must not be parsed and sanitized again.
describe('createMarkdownRenderer', () => {
  const counting = () => vi.fn(sanitizeHtml)

  it('renders like renderMarkdown', () => {
    const text = 'Run:\n\n```ts\nconst a = 1\n```\n\n- one\n- two\n\n| a |\n| - |\n| 1 |\n\n> quote'
    expect(createMarkdownRenderer()(text)).toEqual(renderMarkdown(text))
  })

  it('sanitizes only the block that changed as a reply streams', () => {
    const sanitize = counting()
    const render = createMarkdownRenderer(sanitize)

    render('First paragraph.\n\n- a list\n\nThe last one is wri')
    expect(sanitize).toHaveBeenCalledTimes(3)

    const blocks = render('First paragraph.\n\n- a list\n\nThe last one is written')
    expect(sanitize).toHaveBeenCalledTimes(4)
    expect(blocks.at(-1)).toEqual({ kind: 'html', html: '<p>The last one is written</p>\n' })
  })

  it('renders every block again when a link definition arrives', () => {
    const render = createMarkdownRenderer()
    render('See [docs][d].\n\nMore')

    const [first] = render('See [docs][d].\n\nMore\n\n[d]: https://example.com')

    expect(first).toEqual({ kind: 'html', html: expect.stringContaining('href="https://example.com"') })
  })

  it('renders the blocks of a text edited in the middle again', () => {
    const render = createMarkdownRenderer()
    render('A\n\nB\n\nC')

    expect(render('A\n\nX\n\nC')).toEqual(renderMarkdown('A\n\nX\n\nC'))
  })

  it('forgets the blocks the text no longer has', () => {
    const sanitize = counting()
    const render = createMarkdownRenderer(sanitize)

    render('A\n\nB')
    render('C')
    render('A\n\nB')

    expect(sanitize).toHaveBeenCalledTimes(5)
  })
})
