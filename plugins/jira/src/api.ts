// The Jira Cloud REST API, with Basic auth (account email and API token). Main process only.
// Redirects are not followed, so the credentials only ever reach the site the user entered.
import { COMMENTS_PER_TICKET, MAX_TICKETS, OPEN_TICKETS_JQL, TICKET_FIELDS } from './jira'

export interface JiraCredentials {
  /** An origin from `normalizeSite`, such as `https://acme.atlassian.net`. */
  site: string
  email: string
  token: string
}

const REQUEST_TIMEOUT_MS = 30_000

function failure(status: number, site: string): Error {
  if (status === 401) {
    return new Error(
      'Jira refused the email and API token. Check them in Settings → General: a scoped API token does not work here, use a classic one.'
    )
  }
  if (status === 403) return new Error('Jira refused access to the search.')
  if (status === 404 || (status >= 300 && status < 400)) return new Error(`No Jira site answered at ${site}.`)
  if (status === 429) return new Error('Jira is limiting requests: try again in a minute.')
  return new Error(`Jira answered HTTP ${status}.`)
}

async function request(
  fetch: typeof globalThis.fetch,
  { site, email, token }: JiraCredentials,
  path: string,
  init: RequestInit = {}
): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(`${site}${path}`, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        accept: 'application/json',
        authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
        ...(init.body !== undefined && { 'content-type': 'application/json' })
      }
    })
  } catch (cause) {
    throw new Error(`Jira cannot be reached at ${site}.`, { cause })
  }
  // A manual redirect answers status 0 (an opaque redirect) in browsers and 3xx in Node.
  if (!response.ok) throw failure(response.status === 0 ? 302 : response.status, site)
  if (!(response.headers.get('content-type') ?? '').includes('json')) {
    throw new Error(`No Jira site answered at ${site}.`)
  }
  try {
    return await response.json()
  } catch (cause) {
    throw new Error(`No Jira site answered at ${site}.`, { cause })
  }
}

/** The raw answer describing the user the credentials belong to; rejects with the reason when Jira refuses them. */
export const myself = (fetch: typeof globalThis.fetch, credentials: JiraCredentials) =>
  request(fetch, credentials, '/rest/api/3/myself')

/** Resolves when Jira accepts the credentials; rejects with the reason otherwise. */
export const checkCredentials = async (fetch: typeof globalThis.fetch, credentials: JiraCredentials) => {
  await myself(fetch, credentials)
}

/** The raw answer of a search for `jql`, at most `MAX_TICKETS` issues. */
export const searchTickets = (fetch: typeof globalThis.fetch, credentials: JiraCredentials, jql: string) =>
  request(fetch, credentials, '/rest/api/3/search/jql', {
    method: 'POST',
    body: JSON.stringify({ jql, fields: TICKET_FIELDS, maxResults: MAX_TICKETS })
  })

/** The raw search answer for the open tickets assigned to the user. */
export const searchOpenTickets = (fetch: typeof globalThis.fetch, credentials: JiraCredentials) =>
  searchTickets(fetch, credentials, OPEN_TICKETS_JQL)

/** The raw answer with the newest comments of ticket `key`, at most `COMMENTS_PER_TICKET`. */
export const listComments = (fetch: typeof globalThis.fetch, credentials: JiraCredentials, key: string) =>
  request(
    fetch,
    credentials,
    `/rest/api/3/issue/${encodeURIComponent(key)}/comment?orderBy=-created&maxResults=${COMMENTS_PER_TICKET}`
  )

/** The raw answer listing the boards of a project. */
export const listBoards = (fetch: typeof globalThis.fetch, credentials: JiraCredentials, project: string) =>
  request(fetch, credentials, `/rest/agile/1.0/board?projectKeyOrId=${encodeURIComponent(project)}`)

/** The raw configuration of a board, with its columns. */
export const boardConfiguration = (fetch: typeof globalThis.fetch, credentials: JiraCredentials, board: number) =>
  request(fetch, credentials, `/rest/agile/1.0/board/${board}/configuration`)
