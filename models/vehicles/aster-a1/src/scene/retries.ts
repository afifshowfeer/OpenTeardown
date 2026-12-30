/**
 * Files that could not be fetched, and when each may be asked for again: after 2 s, then 4, 8, 16, then every half minute, so a
 * dropped connection mends itself without a storm of requests.
 */
export class Retries {
  private readonly failed = new Map<string, { times: number; until: number }>()

  /** Notes a failure at `now`, ms; returns how long to leave the file alone, ms. */
  fail(file: string, now: number) {
    const times = (this.failed.get(file)?.times ?? 0) + 1
    const wait = Math.min(30, 2 ** times) * 1000
    this.failed.set(file, { times, until: now + wait })
    return wait
  }

  /** True while the file is to be left alone. */
  waits(file: string, now: number) {
    return now < (this.failed.get(file)?.until ?? 0)
  }

  /** It came in. */
  came(file: string) {
    this.failed.delete(file)
  }
}
