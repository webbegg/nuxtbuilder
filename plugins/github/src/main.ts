import { defineDesktopMain, errorMessage, type DesktopMainRegister } from '@nuxtbuilder/kit/main'
import { GH_ARGS, findInstalledGh, runProgram, type RunProgram } from './gh'
import { GITHUB_CHANNELS, isPullRequestUrl, pullRequestsFrom, type PullRequestList } from './github'

const refusal = (action: string, reason: string) => new Error(`Plugin "github" cannot ${action}: ${reason}`)

/** What the main module is built from; tests replace it with a fake. */
export interface GithubMainDependencies {
  gh: {
    /** The path of the installed `gh`, or `undefined` when it is not installed. */
    find: () => Promise<string | undefined>
    run: RunProgram
  }
}

/**
 * The plugin's main module. The pull requests come from the GitHub CLI, signed in on its own
 * (`gh auth login`); the plugin stores nothing and never sees a token.
 */
export const createGithubMain = ({ gh }: GithubMainDependencies): DesktopMainRegister =>
  defineDesktopMain(({ handle, openExternal }) => {
    handle(GITHUB_CHANNELS.pullRequests, async (): Promise<PullRequestList> => {
      const program = await gh.find()
      if (program === undefined) return { source: 'none' }
      let output: string
      try {
        output = await gh.run(program, [...GH_ARGS])
      } catch (cause) {
        const reason = errorMessage(cause).split('\n')[0]!.trim()
        throw new Error(
          `The GitHub CLI could not list your pull requests (${reason}). Sign in with \`gh auth login\`.`,
          { cause }
        )
      }
      let answer: unknown
      try {
        answer = JSON.parse(output)
      } catch (cause) {
        throw new Error('The GitHub CLI did not answer JSON.', { cause })
      }
      return { source: 'gh', ...pullRequestsFrom(answer) }
    })

    handle(GITHUB_CHANNELS.open, async (_event, url) => {
      if (!isPullRequestUrl(url)) throw refusal('open the pull request', 'that is not a GitHub pull request URL.')
      await openExternal(url)
    })
  })

export default createGithubMain({ gh: { find: findInstalledGh, run: runProgram } })
