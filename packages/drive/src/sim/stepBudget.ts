/**
 * How many of a frame's physics steps the page may run itself, where no worker runs them (none here, or it was given up).
 *
 * A frame runs the steps for the time since the last one. Once a step costs more than the time it stands for (a truck against a
 * rock on a slower computer), every long frame asks for more steps, which makes the next one longer: the picture ends at a few
 * frames a second. So the cost of a step is measured as the drive goes, and a frame runs only as many as fit into a few
 * milliseconds. The others are let go, not caught up later: the vehicle drives in slow motion, and the picture stays smooth.
 *
 * With no page to draw (tests, tools) every step is run: the same inputs then always give the same drive. No 3D code;
 * allocates nothing.
 */

/** What the physics may take of a frame, ms; where frames are long anyway, up to this share of one: that does not build up either. */
const FRAME_MS = 8
const FRAME_SHARE = 1 / 3
/** However slow the steps are, this many are run: the vehicle always moves. */
const LEAST = 4

export class StepBudget {
  /** The time now, ms; null: every step is run. Tests put a clock of their own here. */
  clock: (() => number) | null = typeof document === 'undefined' ? null : () => performance.now()
  /** What one step costs, ms, smoothed over some frames; 0 until some have been run. */
  private cost = 0
  private from = 0

  /** How many of `wanted` steps to run in a frame of `dt` seconds (real time). Call `ran` after them. */
  allow(wanted: number, dt: number) {
    if (!this.clock) return wanted
    this.from = this.clock()
    const ms = Math.max(FRAME_MS, FRAME_SHARE * 1000 * (dt > 0 ? dt : 0))
    return Math.min(wanted, Math.max(LEAST, Math.floor(ms / this.cost)))
  }

  /** `steps` have been run since `allow`. */
  ran(steps: number) {
    if (!this.clock || !(steps > 0)) return
    const cost = (this.clock() - this.from) / steps
    if (this.cost === 0) this.cost = cost
    // Up fast and down slowly, so the number of steps does not jump about; a frame that something else held up counts double at most.
    else if (cost > this.cost) this.cost += (Math.min(cost, 2 * this.cost + 0.05) - this.cost) * 0.5
    else this.cost += (cost - this.cost) * 0.1
  }
}
