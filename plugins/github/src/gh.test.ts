import { describe, expect, it } from 'vitest'
import { GH_ARGS, findGh, ghCandidates, runProgram } from './gh'
import { PULL_REQUESTS_QUERY } from './github'

describe('ghCandidates', () => {
  it('searches each PATH folder, then the Homebrew and MacPorts folders, once each', () => {
    expect(ghCandidates('/usr/bin:/opt/homebrew/bin', 'darwin')).toEqual([
      '/usr/bin/gh',
      '/opt/homebrew/bin/gh',
      '/usr/local/bin/gh',
      '/opt/local/bin/gh'
    ])
  })

  it('searches only PATH on Windows, for gh.exe', () => {
    expect(ghCandidates('C:\\bin;;C:\\tools', 'win32')).toEqual(['C:\\bin\\gh.exe', 'C:\\tools\\gh.exe'])
  })

  it('still searches the Homebrew and MacPorts folders without a PATH', () => {
    expect(ghCandidates(undefined, 'darwin')).toEqual(['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/opt/local/bin/gh'])
  })
})

describe('findGh', () => {
  it('answers the first executable candidate, or undefined', async () => {
    const executable = new Set(['/b/gh', '/c/gh'])
    const isExecutable = async (path: string) => executable.has(path)
    expect(await findGh(['/a/gh', '/b/gh', '/c/gh'], isExecutable)).toBe('/b/gh')
    expect(await findGh(['/a/gh'], isExecutable)).toBeUndefined()
  })
})

describe('GH_ARGS', () => {
  it('runs the pull request query through gh api graphql', () => {
    expect(GH_ARGS).toEqual(['api', 'graphql', '-f', `query=${PULL_REQUESTS_QUERY}`])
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
