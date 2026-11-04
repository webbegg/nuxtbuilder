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
    const [block] = renderMarkdown('<img src="x.png" onerror="alert(1)"><script>alert(2)</script>')

    expect(block).toEqual({ kind: 'html', html: '<p><img src="x.png"></p>\n' })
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
