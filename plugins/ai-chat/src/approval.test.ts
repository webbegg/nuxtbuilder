import { describe, expect, it } from 'vitest'
import { approvalDetail, approvalTitle } from './approval'

describe('approvalDetail', () => {
  it('shows the command Claude wants to run', () => {
    expect(approvalDetail('Bash', { command: 'rm -rf build', description: 'Clean' })).toBe(
      'rm -rf build'
    )
  })

  it('shows the file and the text an edit replaces', () => {
    expect(
      approvalDetail('Edit', { file_path: '/p/a.ts', old_string: 'let a', new_string: 'const a' })
    ).toBe('/p/a.ts\n\n- let a\n+ const a')
    expect(
      approvalDetail('Edit', {
        file_path: '/p/a.ts',
        old_string: 'a',
        new_string: 'b',
        replace_all: true
      })
    ).toBe('/p/a.ts (every occurrence)\n\n- a\n+ b')
  })

  it('shows the file and the content Claude wants to write', () => {
    expect(approvalDetail('Write', { file_path: '/p/b.md', content: '# B' })).toBe('/p/b.md\n\n# B')
  })

  it('shows any other input as JSON', () => {
    expect(approvalDetail('WebFetch', { url: 'https://example.com' })).toBe(
      '{\n  "url": "https://example.com"\n}'
    )
  })

  it('shows an input missing the fields its tool should have as JSON', () => {
    expect(approvalDetail('Bash', { cmd: 'ls' })).toBe('{\n  "cmd": "ls"\n}')
  })
})

describe('approvalTitle', () => {
  it("uses the SDK's sentence when it gives one", () => {
    expect(approvalTitle({ toolName: 'Read', title: 'Claude wants to read a.ts' })).toBe(
      'Claude wants to read a.ts'
    )
  })

  it('names the tool otherwise', () => {
    expect(approvalTitle({ toolName: 'Bash' })).toBe('Claude wants to use Bash')
  })
})
