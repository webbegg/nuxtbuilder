/**
 * Google could not be reached at all: the request failed or timed out without an answer. Unlike
 * an HTTP error, this usually ends when the network comes back, so the sync retries it soon.
 */
export class GoogleUnreachable extends Error {
  override name = 'GoogleUnreachable'
}
