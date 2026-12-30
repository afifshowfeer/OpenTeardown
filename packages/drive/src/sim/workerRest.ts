/**
 * When a vehicle's physics worker stops (both test drives: aster-a1 testDriveStore.ts, titan driveStore.ts): a minute after
 * its drive closes. A worker holds its own copy of the island's ground (63 MB for the car, 65 MB for the truck, measured), too
 * much for a phone that only shows the parts list; stopped at once, it would have to load again for a visitor who
 * comes straight back.
 *
 * The stores call `wait` when the drive closes and `cancel` when it opens, so an open drive has no timer that could stop its
 * worker, however long the page was hidden (a hidden page's timers run late).
 */

/** How long a closed drive's worker is kept, ms (*provisional*). */
export const REST_MS = 60_000

export class WorkerRest {
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly stop: () => void

  constructor(stop: () => void) {
    this.stop = stop
  }

  /** The drive closed: `stop` is called when the time is up. Called again meanwhile, the first call counts. */
  wait() {
    if (this.timer !== null) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.stop()
    }, REST_MS)
    // In Node (the tests) the timer does not keep the process alive.
    ;(this.timer as { unref?: () => void }).unref?.()
  }

  /** The drive opened. */
  cancel() {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }
}
