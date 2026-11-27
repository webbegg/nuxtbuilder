import { z } from 'zod'
import {
  defineAction,
  defineDesktopMain,
  errorMessage,
  nodeTimers,
  type DesktopMainRegister,
  type DesktopTimers
} from '@nuxtbuilder/kit/main'
import { acliSearchArgs, ACLI_SEARCH_ARGS, findInstalledAcli, runProgram, type RunProgram } from './acli'
import {
  boardConfiguration,
  checkCredentials,
  listBoards,
  listComments,
  myself,
  searchOpenTickets,
  searchTickets,
  type JiraCredentials
} from './api'
import {
  JIRA_CHANNELS,
  MAX_COMMENT_TICKETS,
  OPEN_TICKETS_JQL,
  RECENT_OPEN_TICKETS_JQL,
  accountIdFrom,
  boardColumnsFrom,
  boardIdFrom,
  browseUrl,
  commentsFrom,
  connectProblem,
  isTicketKey,
  latestComments,
  newTicketsJql,
  normalizeSite,
  notificationSettingsProblem,
  parseNotificationSettings,
  orderTickets,
  projectOf,
  siteFromIssues,
  ticketsFrom,
  type JiraCommentsResult,
  type JiraConnectRequest,
  type JiraConnection,
  type JiraNotificationSettings,
  type JiraNotificationState,
  type JiraTicket,
  type JiraTicketList
} from './jira'

/** The `secrets` key the API token is stored under. */
const TOKEN_SECRET = 'api-token'

/** The `storage` key the site and email are stored under: `{ site, email }`, not secret. */
const CONNECTION_KEY = 'connection'

/** The `storage` key of the `JiraNotificationSettings`. */
const NOTIFICATIONS_KEY = 'notifications'

/**
 * The `storage` key of the tickets the new-ticket check has seen: `{ scope, keys }`. A check
 * notifies only about keys outside it; none is stored until the first check of a scope.
 */
const SEEN_KEY = 'seen-tickets'

/** How often the new-ticket check runs while the app runs, as often as the ticket card refreshes. */
export const CHECK_INTERVAL_MS = 2 * 60_000

/** The most notifications one check shows; the other new tickets are only marked seen. */
export const MAX_NOTIFICATIONS_PER_CHECK = 5

/** The most ticket keys kept as seen. */
const MAX_SEEN = 500

const refusal = (action: string, reason: string) => new Error(`Plugin "jira" cannot ${action}: ${reason}`)

/** What the main module is built from; tests replace both with fakes. */
export interface JiraMainDependencies {
  fetch: typeof globalThis.fetch
  acli: {
    /** The path of the installed `acli`, or `undefined` when it is not installed. */
    find: () => Promise<string | undefined>
    run: RunProgram
  }
  /** Runs the new-ticket check; the Node timers unless given. */
  timers?: DesktopTimers
  /** Where a failed new-ticket check is reported; the console unless given. */
  log?: Pick<Console, 'warn'>
}

/**
 * The plugin's main module. It keeps the API token in the plugin's encrypted `secrets` and
 * the site and email in its plain `storage`; no channel ever answers the token. The tickets
 * come from the Jira API when a token is set, else from the Atlassian CLI when it is installed.
 */
export const createJiraMain = ({
  fetch,
  acli,
  timers = nodeTimers,
  log = console
}: JiraMainDependencies): DesktopMainRegister =>
  defineDesktopMain(({ handle, onStart, onStop, onResume, secrets, storage, openExternal, notify, addAction }) => {
    /** The site the Atlassian CLI last listed tickets from, to open them there. */
    let cliSite: string | undefined
    /** Project → its board's columns, read once per connection; none when it has no board. */
    const boards = new Map<string, string[][]>()

    /**
     * `fetch` that also stops each request when `signal`, the assistant's run, stops. A request
     * keeps its own timeout too.
     */
    const fetchWith = (signal?: AbortSignal): typeof globalThis.fetch =>
      signal === undefined
        ? fetch
        : (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal })

    /** A project's board columns; none when it has no board or it cannot be read (then read again next time). */
    async function boardColumns(current: JiraCredentials, project: string, signal?: AbortSignal): Promise<string[][]> {
      const known = boards.get(project)
      if (known) return known
      const get = fetchWith(signal)
      try {
        const board = boardIdFrom(await listBoards(get, current, project), project)
        const columns = board === undefined ? [] : boardColumnsFrom(await boardConfiguration(get, current, board))
        boards.set(project, columns)
        return columns
      } catch (error) {
        // A stopped run stops; it answers no tickets in the wrong order.
        if (signal?.aborted) throw error
        return []
      }
    }

    async function ordered(current: JiraCredentials, tickets: JiraTicket[], signal?: AbortSignal): Promise<JiraTicket[]> {
      const projects = [...new Set(tickets.map((ticket) => projectOf(ticket.key)))]
      const columns = await Promise.all(projects.map((project) => boardColumns(current, project, signal)))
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

    /** The Atlassian CLI's answer to `args`; `undefined` when it is not installed. */
    async function cliSearch(args: readonly string[], signal?: AbortSignal): Promise<unknown> {
      const program = await acli.find()
      if (program === undefined) return undefined
      let output: string
      try {
        output = await (signal ? acli.run(program, [...args], { signal }) : acli.run(program, [...args]))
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
      return answer
    }

    async function cliTickets(signal?: AbortSignal): Promise<JiraTicketList> {
      const answer = await cliSearch(ACLI_SEARCH_ARGS, signal)
      if (answer === undefined) return { source: 'none' }
      // The CLI reads no boards: in progress before to do, in the search's order (latest update first).
      return { source: 'cli', tickets: orderTickets(ticketsFrom(answer), new Map()) }
    }

    async function tickets(signal?: AbortSignal): Promise<JiraTicketList> {
      const current = await credentials()
      if (!current) return cliTickets(signal)
      const found = ticketsFrom(await searchOpenTickets(fetchWith(signal), current))
      return { source: 'api', tickets: await ordered(current, found, signal) }
    }

    handle(JIRA_CHANNELS.tickets, () => tickets())

    // Jira Cloud has no unread state: the comments by others on the user's recently updated open
    // tickets. Reads only; nothing is ever written to Jira. The CLI reads tickets only.
    async function comments(signal?: AbortSignal): Promise<JiraCommentsResult> {
      const current = await credentials()
      if (!current) return { source: (await acli.find()) === undefined ? 'none' : 'cli', comments: [] }
      const fetch = fetchWith(signal)
      const accountId = accountIdFrom(await myself(fetch, current))
      if (accountId === undefined) throw new Error('Jira did not say which account the API token belongs to.')
      const tickets = ticketsFrom(await searchTickets(fetch, current, RECENT_OPEN_TICKETS_JQL)).slice(0, MAX_COMMENT_TICKETS)
      const now = Date.now()
      const perTicket = await Promise.all(
        tickets.map(async (ticket) => {
          try {
            return commentsFrom(await listComments(fetch, current, ticket.key), { site: current.site, accountId, ticket, now })
          } catch (error) {
            // One ticket's comments failing leaves only that ticket out; a stopped run stops.
            if (signal?.aborted) throw error
            return []
          }
        })
      )
      return { source: 'api', comments: latestComments(perTicket.flat()) }
    }

    handle(JIRA_CHANNELS.comments, () => comments())

    /** `read`, saying it stopped when the run's `signal` stopped it, not why the request failed. */
    async function stoppable<T>(signal: AbortSignal | undefined, read: Promise<T>): Promise<T> {
      try {
        return await read
      } catch (cause) {
        if (signal?.aborted) throw new Error('The Jira read was stopped.', { cause })
        throw cause
      }
    }

    // The same reads for the assistant (kit ADR 0009). They never write to Jira.
    addAction(
      defineAction({
        name: 'tickets',
        title: 'List my Jira tickets',
        description:
          'The open Jira tickets assigned to the user, in board order: key, summary, status, priority, type and URL. `source` says where they came from: the API, the Atlassian CLI, or none when Jira is not set up.',
        input: z.object({}),
        readOnly: true,
        run: (_input, { signal }) => stoppable(signal, tickets(signal))
      })
    )
    addAction(
      defineAction({
        name: 'comments',
        title: 'Read the latest Jira comments',
        description:
          'The latest comments other people left on the user\'s recently updated open Jira tickets, newest first. Only with an API token set; the CLI reads no comments.',
        input: z.object({}),
        readOnly: true,
        run: (_input, { signal }) => stoppable(signal, comments(signal))
      })
    )

    handle(JIRA_CHANNELS.open, async (_event, key) => {
      if (!isTicketKey(key)) throw refusal('open the ticket', 'that is not a Jira ticket key.')
      const site = (await credentials())?.site ?? cliSite
      if (site === undefined) throw refusal('open the ticket', 'no Jira site is known.')
      await openExternal(browseUrl(site, key))
    })

    // New-ticket notifications (Settings → Notifications), checked here in the main process
    // while the app runs, whether or not a page shows the tickets.

    const notificationSettings = async (): Promise<JiraNotificationSettings> =>
      parseNotificationSettings(await storage.get(NOTIFICATIONS_KEY))

    async function notificationState(): Promise<JiraNotificationState> {
      const settings = await notificationSettings()
      const available = (await credentials()) !== undefined || (await acli.find()) !== undefined
      return { ...settings, available }
    }

    handle(JIRA_CHANNELS.notificationSettings, () => notificationState())

    handle(JIRA_CHANNELS.setNotificationSettings, async (_event, request) => {
      const problem = notificationSettingsProblem(request)
      if (problem !== undefined) throw refusal('save the notification settings', problem)
      const { newTickets, scope } = request as JiraNotificationSettings
      const previous = await notificationSettings()
      await storage.set(NOTIFICATIONS_KEY, { newTickets, scope })
      // The first check after turning the switch on, or of another scope, notifies nothing.
      if (newTickets !== previous.newTickets || scope !== previous.scope) await storage.delete(SEEN_KEY)
      return notificationState()
    })

    /** The site to open a ticket on, and the tickets of a search for `jql`; `undefined` with no source. */
    async function search(jql: string): Promise<{ site: string | undefined; tickets: JiraTicket[] } | undefined> {
      const current = await credentials()
      if (current) return { site: current.site, tickets: ticketsFrom(await searchTickets(fetch, current, jql)) }
      const answer = await cliSearch(acliSearchArgs(jql))
      return answer === undefined ? undefined : { site: siteFromIssues(answer) ?? cliSite, tickets: ticketsFrom(answer) }
    }

    async function seenKeys(scope: string): Promise<string[] | undefined> {
      const seen = (await storage.get(SEEN_KEY)) as { scope?: unknown; keys?: unknown } | undefined
      if (seen?.scope !== scope || !Array.isArray(seen.keys)) return undefined
      return seen.keys.filter((key): key is string => typeof key === 'string')
    }

    async function checkNewTickets(): Promise<void> {
      const { newTickets, scope } = await notificationSettings()
      if (!newTickets) return
      let jql: string | undefined = newTicketsJql(scope, [])
      if (scope === 'projects') {
        const assigned = await search(OPEN_TICKETS_JQL)
        jql = newTicketsJql(scope, [...new Set((assigned?.tickets ?? []).map((ticket) => projectOf(ticket.key)))])
      }
      if (jql === undefined) return
      const found = await search(jql)
      if (!found) return
      const seen = await seenKeys(scope)
      const keys = found.tickets.map((ticket) => ticket.key)
      await storage.set(SEEN_KEY, { scope, keys: [...new Set([...keys, ...(seen ?? [])])].slice(0, MAX_SEEN) })
      // The first check of a scope only learns what is there.
      if (seen === undefined) return
      const { site } = found
      for (const ticket of found.tickets.filter(({ key }) => !seen.includes(key)).slice(0, MAX_NOTIFICATIONS_PER_CHECK)) {
        notify({
          title: 'New Jira ticket',
          body: `${ticket.key} ${ticket.summary}`.trim(),
          onClick: site === undefined ? undefined : () => openExternal(browseUrl(site, ticket.key))
        })
      }
    }

    let timer: unknown
    let running: Promise<void> | undefined
    let stopped = false

    /** Runs a check now unless one is running, then the next one `CHECK_INTERVAL_MS` later. */
    function check(): Promise<void> {
      running ??= checkNewTickets()
        .catch((error: unknown) => log.warn('[jira] could not check for new tickets', error))
        .finally(() => {
          running = undefined
          if (timer !== undefined) timers.clearTimeout(timer)
          timer = stopped ? undefined : timers.setTimeout(() => void check(), CHECK_INTERVAL_MS)
        })
      return running
    }

    onStart(() => {
      stopped = false
      void check()
    })
    // Timers do not run during sleep: check on waking up.
    onResume(() => void check())
    onStop(() => {
      stopped = true
      if (timer !== undefined) timers.clearTimeout(timer)
      timer = undefined
    })
  })

export default createJiraMain({
  fetch: (...args) => globalThis.fetch(...args),
  acli: { find: findInstalledAcli, run: runProgram }
})
