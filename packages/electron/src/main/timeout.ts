/** The usual error for work that did not finish in time. */
export class TimeoutError extends Error {
  override name = 'TimeoutError'
}

/**
 * Settles like `work`, unless `ms` pass first: then it rejects with the error `timeoutError`
 * builds at that moment. The timer never outlives `work`.
 */
export function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  timeoutError: () => Error
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(timeoutError()), ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}
