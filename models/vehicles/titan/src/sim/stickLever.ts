/**
 * A pad's thumbstick as the hand on the gear lever, and the button that lends the same stick to the camera. No DOM, no 3D
 * code: ui/driveActions.ts reads the pad and gives these what it read.
 *
 * The lever follows the stick as the knob on the screen follows a finger (driveHand.ts `drag`), with one difference: a
 * finger lets go where it is, a stick springs back through the gate. So a stick on its way back lets go of the lever (the
 * detent keeps the gear), and only a new push takes the gear out: the other way along the slot, into another slot, or
 * straight across for neutral.
 */

import { MAIN_L, MAIN_R } from './gearbox.ts'
import { slotGear, slotTarget } from './shifter.ts'

/** The stick's thresholds, of its travel past the dead zone. *Provisional.* */
export const STICK = {
  /** Along the gate: a push into a slot from here, until it falls back to `ease`. */
  push: 0.5, ease: 0.4,
  /** Across the gate: beyond this is the left or right plane, give or take `sticky` for the plane it is in. */
  plane: 0.42, sticky: 0.1,
  /** Straight across this far takes a gear out to neutral. */
  across: 0.6,
  /** Nearer the middle than this is let go. */
  rest: 0.3,
  /** After a push the lever is let alone this long, s, while the stick springs back. */
  quiet: 0.15,
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v))

export class StickLever {
  /** The slot being pushed into (a main collar gear), 0 none. */
  private pushed = 0
  private quietUntil = -Infinity
  /** Nothing until the stick has been back in the middle (it was the camera's a moment ago). */
  private wait = false

  /** The stick is taken away from the lever: it must come back to the middle before it moves the lever again. */
  lend() {
    this.pushed = 0
    this.wait = true
  }

  /**
   * Where the hand pulls the lever for the stick at x (1 right), y (1 forward), or null when it lets go. `engaged` is the main
   * collar's gear that is in (0 none), `now` in seconds.
   */
  step(x: number, y: number, engaged: number, now: number): { x: number; y: number } | null {
    const S = STICK, v = Math.hypot(x, y)
    if (v < S.rest) {
      this.pushed = 0
      this.wait = false
    }
    if (this.wait || v === 0) return null
    if (this.pushed) {
      const along = y * slotTarget(this.pushed).y
      if (along >= S.ease) {
        // Once the gear is in, the slot's walls hold the lever: the stick may wander across.
        return this.into(engaged === this.pushed ? engaged : this.slotAt(x, y), now)
      }
      if (along > -S.ease && now < this.quietUntil) return null
      this.pushed = 0
    }
    if (Math.abs(y) > S.push) return this.into(this.slotAt(x, y), now)
    if (now < this.quietUntil) return null
    if (engaged) return Math.abs(x) > S.across ? { x: Math.sign(x), y: 0 } : null
    // On the rail the knob goes where the stick is (a round stick reaches the corners of a square gate).
    return { x: clamp(x * 1.3), y: y * 0.9 }
  }

  /** At Automatic, the lever is a selector: the slot just pushed into, once a push (D, R, L, or back to N), or −1. */
  select(x: number, y: number): number {
    if (Math.hypot(x, y) < STICK.rest) {
      this.pushed = 0
      this.wait = false
    }
    if (this.wait || Math.abs(y) <= STICK.push) return -1
    const slot = this.slotAt(x, y)
    if (slot === this.pushed) return -1
    this.pushed = slot
    return slot === MAIN_R || slot === MAIN_L ? slot : y > 0 ? 2 : 0
  }

  private into(slot: number, now: number) {
    this.pushed = slot
    this.quietUntil = now + STICK.quiet
    return slotTarget(slot)
  }

  private slotAt(x: number, y: number) {
    const was = this.pushed ? slotTarget(this.pushed).x : 0
    const edge = (side: 1 | -1) => STICK.plane + (was === side ? -STICK.sticky : this.pushed ? STICK.sticky : 0)
    return slotGear(x > edge(1) ? 1 : x < -edge(-1) ? -1 : 0, y > 0 ? 1 : -1)
  }
}

/** A press shorter than this is a click, s; longer, a hold. *Provisional.* */
export const CLICK = 0.3

/**
 * The button that lends the lever's stick to the camera, like a hand brake: held, the stick is the camera's until it is let
 * go; clicked, it stays the camera's until the next click.
 */
export class StickCamera {
  private latched = false
  private since = NaN

  /** The stick moves the camera now. */
  get on() { return this.latched || !Number.isNaN(this.since) }

  press(now: number) { this.since = now }

  /** Let go: true when it was a click that changed who has the stick. */
  release(now: number) {
    if (Number.isNaN(this.since)) return false
    const click = now - this.since < CLICK
    this.since = NaN
    this.latched = click && !this.latched
    return click
  }

  reset() {
    this.latched = false
    this.since = NaN
  }
}
