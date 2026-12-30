/**
 * The time a page still owes a physics worker that has fallen behind (both vehicles' links: aster-a1 carLink.ts, titan
 * truckLink.ts).
 *
 * Every page frame goes to the worker as one message. A worker that cannot keep up would find more and more of them waiting,
 * and the steering would answer later and later. So with more than two answers missing, and the oldest later than it should
 * be, a frame is not sent: its time is kept here and goes along with the next ones, as much again as they have themselves
 * at most, so the vehicle is back in step a few frames later. A worker too slow for real time never gets back in step: it is
 * given no more than each frame's own time, as longer frames would only move the vehicle less often, and what is owed beyond
 * `most` is let go. The vehicle then drives in slow motion, but it still answers the wheel.
 *
 * The unit is the link's own (simulated seconds, or whole body steps). No 3D code; allocates nothing.
 */

/** Answers that may be missing: the page reads two frames behind (carLink.ts `update`). */
const MISSING = 2
/** An answer is late after this, ms: just under three frames at 60 a second. A faster screen has more frames under way without any being late. */
const LATE_MS = 45
/** How much of the time to the next frame the worker may be given work for. */
const BUSY = 0.85
/** How fast `cost` follows the worker's frames: one that something else held up is forgotten after a few. */
const FOLLOW = 0.25

export class FrameDebt {
  /** What is owed, and the most that is kept or sent in one frame. */
  owed = 0
  private readonly most: number
  /** The unit is a whole step: no parts of one. */
  private readonly whole: boolean
  /** What one unit costs the worker, ms (of its last frames). */
  private cost = 0

  constructor(most: number, whole = false) {
    this.most = most
    this.whole = whole
  }

  /** The worker ran a frame of `units` in `ms`. */
  took(units: number, ms: number) {
    if (units > 0) this.cost += (ms / units - this.cost) * FOLLOW
  }

  /** Whether the worker has fallen behind; `sentAt` holds when each unanswered frame went, the oldest first (ms, as `now`). */
  behind(sentAt: readonly number[], now: number) {
    return sentAt.length > MISSING && now - sentAt[0] > LATE_MS
  }

  /** A frame of `own` that is not sent. */
  keep(own: number) {
    this.owed = Math.min(this.most, this.owed + own)
  }

  /** What goes along with a frame of `own` that is sent, `ms` after the last one. */
  along(own: number, ms: number) {
    if (this.owed === 0) return 0
    const room = this.cost > 0 ? (BUSY * ms) / this.cost - own : own
    let more = Math.max(0, Math.min(this.owed, own, room, this.most - own))
    if (this.whole) more = Math.floor(more)
    this.owed -= more
    return more
  }

  /** The vehicle was put somewhere new: the time it stood at the old place is not run at the new one. */
  clear() {
    this.owed = 0
  }
}
