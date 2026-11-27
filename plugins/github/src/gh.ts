// The GitHub CLI (`gh`), the source of the pull requests; it keeps its own sign-in
// (`gh auth login`). Main process only. An app started from the Finder or at login does not get
// the shell's PATH, so besides PATH the Homebrew and MacPorts folders are searched too.
import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { access } from 'node:fs/promises'
import { posix, win32 } from 'node:path'
import { MAX_UNREAD, PULL_REQUESTS_QUERY, REPOSITORIES_QUERY } from './github'

/** Runs `file` with `args` and resolves with its standard output; rejects with its error output. */
export type RunProgram = (file: string, args: string[], options?: { signal?: AbortSignal }) => Promise<string>

/** Where Homebrew (Apple Silicon, then Intel Macs and Linuxbrew) and MacPorts install programs. */
const PACKAGE_MANAGER_DIRECTORIES = ['/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin']

/** How long a query may run before it is stopped. */
const RUN_TIMEOUT_MS = 30_000

/** The query `gh` runs: both pull request searches, answered as JSON. */
export const GH_ARGS: readonly string[] = ['api', 'graphql', '-f', `query=${PULL_REQUESTS_QUERY}`]

/** Who `gh` is signed in as. */
export const GH_USER_ARGS: readonly string[] = ['api', 'user']

/** The repositories the account can see. */
export const GH_REPOSITORIES_ARGS: readonly string[] = ['api', 'graphql', '-f', `query=${REPOSITORIES_QUERY}`]

/** The unread notifications, GitHub's default for the list; a plain read, nothing is marked read. */
export const GH_UNREAD_ARGS: readonly string[] = ['api', `notifications?per_page=${MAX_UNREAD}`]

/** A read of one REST `path`, such as a comment's. */
export const ghApiArgs = (path: string): string[] => ['api', path]

/** A query for `gh api graphql`. */
export const ghGraphqlArgs = (query: string): string[] => ['api', 'graphql', '-f', `query=${query}`]

/** The paths `gh` may be at, in search order: each PATH folder, then the package manager folders. */
export function ghCandidates(pathEnv: string | undefined, platform: NodeJS.Platform): string[] {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const folders = (pathEnv ?? '').split(windows ? ';' : ':').filter((folder) => folder !== '')
  if (!windows) folders.push(...PACKAGE_MANAGER_DIRECTORIES)
  return [...new Set(folders.map((folder) => path.join(folder, windows ? 'gh.exe' : 'gh')))]
}

/** The first of `candidates` that `isExecutable`, or `undefined` when none is. */
export async function findGh(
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

/** The installed `gh`, looked up again on each call so installing it needs no restart. */
export const findInstalledGh = (): Promise<string | undefined> =>
  findGh(ghCandidates(process.env.PATH, process.platform), isExecutable)
