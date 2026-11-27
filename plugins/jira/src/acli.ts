// The Atlassian CLI (`acli`), the fallback source of tickets when no API token is set. Main
// process only. An app started from the Finder or at login does not get the shell's PATH, so
// besides PATH the Homebrew folders are searched too.
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { posix, win32 } from 'node:path'
import { MAX_TICKETS, OPEN_TICKETS_JQL } from './jira'

/** Runs `file` with `args` and resolves with its standard output; rejects with its error output. */
export type RunProgram = (file: string, args: string[], options?: { signal?: AbortSignal }) => Promise<string>

/** Where Homebrew installs programs: Apple Silicon, then Intel Macs (and Linuxbrew setups). */
const HOMEBREW_DIRECTORIES = ['/opt/homebrew/bin', '/usr/local/bin']

/** How long a search may run before it is stopped. */
const RUN_TIMEOUT_MS = 30_000

/** The arguments of a CLI search for `jql`, as JSON: the same fields and limit as the API search. */
export const acliSearchArgs = (jql: string): readonly string[] => [
  'jira',
  'workitem',
  'search',
  '--jql',
  jql,
  '--fields',
  'key,summary,status,priority,issuetype',
  '--limit',
  String(MAX_TICKETS),
  '--json'
]

/** The search the CLI runs: the same tickets as the API search, as JSON. */
export const ACLI_SEARCH_ARGS: readonly string[] = acliSearchArgs(OPEN_TICKETS_JQL)

/** The paths `acli` may be at, in search order: each PATH folder, then the Homebrew folders. */
export function acliCandidates(pathEnv: string | undefined, platform: NodeJS.Platform): string[] {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const folders = (pathEnv ?? '').split(windows ? ';' : ':').filter((folder) => folder !== '')
  if (!windows) folders.push(...HOMEBREW_DIRECTORIES)
  return [...new Set(folders.map((folder) => path.join(folder, windows ? 'acli.exe' : 'acli')))]
}

/** The first of `candidates` that `isExecutable`, or `undefined` when none is. */
export async function findAcli(
  candidates: string[],
  isExecutable: (path: string) => Promise<boolean>
): Promise<string | undefined> {
  for (const candidate of candidates) {
    if (await isExecutable(candidate)) return candidate
  }
  return undefined
}

const isExecutable = (path: string) =>
  access(path, constants.X_OK).then(
    () => true,
    () => false
  )

/** Runs a program without a shell; the rejection's message is its error output, when it has one. */
export const runProgram: RunProgram = (file, args, { signal } = {}) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      // An aborted `signal` (the assistant's run was stopped) kills the program.
      { maxBuffer: 16 * 1024 * 1024, timeout: RUN_TIMEOUT_MS, windowsHide: true, ...(signal && { signal }) },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        const output = String(stderr).trim() || String(stdout).trim()
        reject(new Error(output || error.message, { cause: error }))
      }
    )
  })

/** The installed `acli`, looked up again on each call so installing it needs no restart. */
export const findInstalledAcli = (): Promise<string | undefined> =>
  findAcli(acliCandidates(process.env.PATH, process.platform), isExecutable)
