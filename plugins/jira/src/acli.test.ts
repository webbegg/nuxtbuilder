import { describe, expect, it } from 'vitest'
import { ACLI_SEARCH_ARGS, acliCandidates, findAcli, runProgram } from './acli'
import { MAX_TICKETS, OPEN_TICKETS_JQL } from './jira'

describe('acliCandidates', () => {
  it('looks in PATH first, then in the Homebrew folders a GUI-launched app may not have', () => {
    expect(acliCandidates('/usr/bin:/opt/homebrew/bin:/bin', 'darwin')).toEqual([
      '/usr/bin/acli',
      '/opt/homebrew/bin/acli',
      '/bin/acli',
      '/usr/local/bin/acli'
    ])
  })

  it('still looks in the Homebrew folders without a PATH, and skips empty PATH entries', () => {
    expect(acliCandidates(undefined, 'linux')).toEqual(['/opt/homebrew/bin/acli', '/usr/local/bin/acli'])
    expect(acliCandidates('::/usr/bin', 'linux')).toEqual([
      '/usr/bin/acli',
      '/opt/homebrew/bin/acli',
      '/usr/local/bin/acli'
    ])
  })

  it('uses acli.exe and the ; separator on Windows, without the Homebrew folders', () => {
    expect(acliCandidates('C:\\Tools;C:\\Bin', 'win32')).toEqual(['C:\\Tools\\acli.exe', 'C:\\Bin\\acli.exe'])
  })
})

describe('findAcli', () => {
  it('answers the first candidate that is an executable file', async () => {
    const executable = new Set(['/opt/homebrew/bin/acli', '/usr/local/bin/acli'])
    expect(
      await findAcli(['/usr/bin/acli', '/opt/homebrew/bin/acli', '/usr/local/bin/acli'], async (path) =>
        executable.has(path)
      )
    ).toBe('/opt/homebrew/bin/acli')
  })

  it('answers undefined when none is', async () => {
    expect(await findAcli(['/usr/bin/acli'], async () => false)).toBeUndefined()
  })
})

describe('ACLI_SEARCH_ARGS', () => {
  it('searches the open tickets with the same JQL as the API, as JSON', () => {
    expect(ACLI_SEARCH_ARGS).toEqual([
      'jira',
      'workitem',
      'search',
      '--jql',
      OPEN_TICKETS_JQL,
      '--fields',
      'key,summary,status,priority,issuetype',
      '--limit',
      String(MAX_TICKETS),
      '--json'
    ])
  })
})

describe('runProgram', () => {
  // Node itself as the program, so the test runs on every system.
  const LONG = ['-e', 'setTimeout(() => {}, 20000)']

  it('kills the program when the signal aborts, so a stopped run stops it', async () => {
    const controller = new AbortController()
    const started = Date.now()
    const running = runProgram(process.execPath, LONG, { signal: controller.signal })
    setTimeout(() => controller.abort(), 100)
    await expect(running).rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it('answers the program\'s output without a signal', async () => {
    expect(await runProgram(process.execPath, ['-e', 'process.stdout.write("ok")'])).toBe('ok')
  })
})
