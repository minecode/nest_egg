/** A chunk of the app could not be loaded (network down, or a new version replaced the old files).
 *  lazyNamed (lazyPage.ts) throws it; `retry()` makes the next render download the chunk again, and
 *  the error boundaries call it from «Recarregar». Its own module so the entry (ErrorBoundary) does not
 *  pull in the page table. */
export class ChunkLoadError extends Error {
  readonly retry: () => void
  /** consecutive failures of this chunk (1 on the first; back to 0 once it loads) */
  readonly failures: number

  constructor(cause: unknown, retry: () => void, failures = 1) {
    super('A part of the app could not be loaded', { cause })
    this.name = 'ChunkLoadError'
    this.retry = retry
    this.failures = failures
  }
}
