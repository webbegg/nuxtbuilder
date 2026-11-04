// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown'

describe('renderMarkdown', () => {
  it('renders GitHub-flavored markdown with line breaks', () => {
    expect(renderMarkdown('**Hi**\nthere\n\n- one\n- ~~two~~')).toEqual([
      {
        kind: 'html',
        html: '<p><strong>Hi</strong><br>there</p>\n<ul>\n<li>one</li>\n<li><del>two</del></li>\n</ul>\n'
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
