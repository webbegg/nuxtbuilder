// The one way the main module runs git in a linked folder: without a shell, with its arguments
// as a list, and without what the folder's repository or the app's environment could make it
// run or read instead. Used by the checkpoints, the @ menu's listing, the branches and the
// worktrees. Main module only: it runs the `git` program.
import { execFile } from 'node:child_process'

/**
 * Settings that keep the repository's own hooks and file-system monitor from running. Clean
 * filters still run (Git LFS needs them to hash its files).
 */
const SAFE_CONFIG = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false']

/**
 * The environment git runs with: the process's, without the inherited `GIT_*` variables, which
 * could point it at another repository, index or work tree, or change its configuration, plus
 * `env` (the variables the caller sets on purpose, such as `GIT_INDEX_FILE`).
 */
function gitEnvironment(env: Record<string, string>): NodeJS.ProcessEnv {
  const inherited = { ...process.env }
  for (const name of Object.keys(inherited)) if (name.startsWith('GIT_')) delete inherited[name]
  return { ...inherited, ...env }
}

export interface GitOptions {
  /** Variables set for this run only, such as `GIT_INDEX_FILE`. */
  env?: Record<string, string>
  /** The most output kept, in bytes; more fails the run. 64 MiB unless given. */
  maxBuffer?: number
  /** How long the run may take, in milliseconds. A minute unless given. */
  timeout?: number
  /**
   * Whether output longer than `maxBuffer` resolves cut at about that length instead of
   * failing the run (git is stopped there).
   */
  truncate?: boolean
}

/**
 * Runs git in `cwd` with `args` and resolves with its output. A failure rejects with git's own
 * message (its stderr), so it can be shown as is.
 */
export function git(cwd: string, args: string[], options: GitOptions = {}): Promise<string> {
  const { env = {}, maxBuffer = 64 * 1024 * 1024, timeout = 60_000, truncate = false } = options
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      [...SAFE_CONFIG, ...args],
      { cwd, env: gitEnvironment(env), maxBuffer, timeout, windowsHide: true },
      (error, stdout, stderr) => {
        const overflow = (error as { code?: unknown } | null)?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        if (overflow && truncate) resolve(String(stdout))
        else if (error) reject(new Error(String(stderr ?? '').trim() || error.message, { cause: error }))
        else resolve(String(stdout))
      }
    )
  })
}
