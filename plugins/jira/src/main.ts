import { defineDesktopMain, errorMessage, type DesktopMainRegister } from '@nuxtbuilder/kit/main'
import { ACLI_SEARCH_ARGS, findInstalledAcli, runProgram, type RunProgram } from './acli'
import { boardConfiguration, checkCredentials, listBoards, searchOpenTickets, type JiraCredentials } from './api'
import {
  JIRA_CHANNELS,
  boardColumnsFrom,
  boardIdFrom,
  browseUrl,
  connectProblem,
  isTicketKey,
  normalizeSite,
  orderTickets,
  projectOf,
  siteFromIssues,
  ticketsFrom,
  type JiraConnectRequest,
  type JiraConnection,
  type JiraTicket,
  type JiraTicketList
} from './jira'

/** The `secrets` key the API token is stored under. */
const TOKEN_SECRET = 'api-token'

/** The `storage` key the site and email are stored under: `{ site, email }`, not secret. */
const CONNECTION_KEY = 'connection'

const refusal = (action: string, reason: string) => new Error(`Plugin "jira" cannot ${action}: ${reason}`)

/** What the main module is built from; tests replace both with fakes. */
export interface JiraMainDependencies {
  fetch: typeof globalThis.fetch
  acli: {
    /** The path of the installed `acli`, or `undefined` when it is not installed. */
    find: () => Promise<string | undefined>
    run: RunProgram
  }
}

/**
 * The plugin's main module. It keeps the API token in the plugin's encrypted `secrets` and
 * the site and email in its plain `storage`; no channel ever answers the token. The tickets
 * come from the Jira API when a token is set, else from the Atlassian CLI when it is installed.
 */
export const createJiraMain = ({ fetch, acli }: JiraMainDependencies): DesktopMainRegister =>
  defineDesktopMain(({ handle, secrets, storage, openExternal }) => {
    /** The site the Atlassian CLI last listed tickets from, to open them there. */
    let cliSite: string | undefined
    /** Project → its board's columns, read once per connection; none when it has no board. */
    const boards = new Map<string, string[][]>()

    /** A project's board columns; none when it has no board or it cannot be read (then read again next time). */
    async function boardColumns(current: JiraCredentials, project: string): Promise<string[][]> {
      const known = boards.get(project)
      if (known) return known
      try {
        const board = boardIdFrom(await listBoards(fetch, current, project), project)
        const columns = board === undefined ? [] : boardColumnsFrom(await boardConfiguration(fetch, current, board))
        boards.set(project, columns)
        return columns
      } catch {
        return []
      }
    }

    async function ordered(current: JiraCredentials, tickets: JiraTicket[]): Promise<JiraTicket[]> {
      const projects = [...new Set(tickets.map((ticket) => projectOf(ticket.key)))]
      const columns = await Promise.all(projects.map((project) => boardColumns(current, project)))
      return orderTickets(tickets, new Map(projects.map((project, index) => [project, columns[index]!])))
    }

    async function credentials(): Promise<JiraCredentials | undefined> {
      const [stored, token] = await Promise.all([storage.get(CONNECTION_KEY), secrets.get(TOKEN_SECRET)])
      const { site, email } = (typeof stored === 'object' && stored !== null ? stored : {}) as Record<string, unknown>
      const origin = normalizeSite(site)
      if (token === undefined || origin === undefined || origin !== site || typeof email !== 'string') return undefined
      return { site: origin, email, token }
    }

    const connection = async (): Promise<JiraConnection> => {
      const current = await credentials()
      return current ? { status: 'api-token', site: current.site, email: current.email } : { status: 'none' }
    }

    handle(JIRA_CHANNELS.connection, () => connection())

    handle(JIRA_CHANNELS.connect, async (_event, request) => {
      // From the renderer: check it, and never echo the token in an error.
      const problem = connectProblem(request)
      if (problem !== undefined) throw refusal('connect to Jira', problem)
      const { site, email, token } = request as JiraConnectRequest
      const checked = { site: normalizeSite(site)!, email: email.trim(), token: token.trim() }
      await checkCredentials(fetch, checked)
      await secrets.set(TOKEN_SECRET, checked.token)
      await storage.set(CONNECTION_KEY, { site: checked.site, email: checked.email })
      boards.clear()
      return connection()
    })

    handle(JIRA_CHANNELS.disconnect, async () => {
      await secrets.delete(TOKEN_SECRET)
      await storage.delete(CONNECTION_KEY)
      boards.clear()
      return connection()
    })

    async function cliTickets(): Promise<JiraTicketList> {
      const program = await acli.find()
      if (program === undefined) return { source: 'none' }
      let output: string
      try {
        output = await acli.run(program, [...ACLI_SEARCH_ARGS])
      } catch (cause) {
        const reason = errorMessage(cause).split('\n')[0]!.trim()
        throw new Error(
          `The Atlassian CLI could not list your tickets (${reason}). Sign in with \`acli jira auth login\`, or set an API token in Settings → General.`,
          { cause }
        )
      }
      let answer: unknown
      try {
        answer = JSON.parse(output)
      } catch (cause) {
        throw new Error('The Atlassian CLI did not answer JSON.', { cause })
      }
      cliSite = siteFromIssues(answer) ?? cliSite
      // The CLI reads no boards: in progress before to do, in the search's order (latest update first).
      return { source: 'cli', tickets: orderTickets(ticketsFrom(answer), new Map()) }
    }

    handle(JIRA_CHANNELS.tickets, async (): Promise<JiraTicketList> => {
      const current = await credentials()
      if (!current) return cliTickets()
      return { source: 'api', tickets: await ordered(current, ticketsFrom(await searchOpenTickets(fetch, current))) }
    })

    handle(JIRA_CHANNELS.open, async (_event, key) => {
      if (!isTicketKey(key)) throw refusal('open the ticket', 'that is not a Jira ticket key.')
      const site = (await credentials())?.site ?? cliSite
      if (site === undefined) throw refusal('open the ticket', 'no Jira site is known.')
      await openExternal(browseUrl(site, key))
    })
  })

export default createJiraMain({
  fetch: (...args) => globalThis.fetch(...args),
  acli: { find: findInstalledAcli, run: runProgram }
})
