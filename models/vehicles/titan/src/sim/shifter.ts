/**
 * The gear lever, the range switch and the splitter button (TRUCK.md 2.4, 3.3). The lever is a point in its gate:
 *
 *      R       1/5      3/7          X across: −1, 0, 1 (the three planes); Y along: 1 forwards, −1 back, 0 the neutral rail
 *      |        |        |
 *      +--------+--------+   <- neutral rail, spring-centred across on the 1/5 - 2/6 plane
 *      |        |        |
 *      L       2/6      4/8
 *
 * The hand (Controls leverX, leverY, leverForce) pulls it towards a point; it moves across only on the rail and along only
 * in a plane. Halfway along a slot the collar meets the gear's teeth: the lever goes no further until the collar is in
 * (held while it moves or grinds), is kicked back to neutral when the collar is refused (and stays short of the teeth
 * until the hand lets go or heads back), and is held in gear while the collar is stuck. Let go in neutral, the spring
 * centres it on the 1/5 - 2/6 plane; let go in gear, the detent holds it.
 *
 * A key, a pad, an H-shifter or touch only sets where the hand pulls: `slotTarget` gives the point for a slot (phase 9
 * binds them). The switch and button are plain preselections (Controls range, split): the gearbox shifts when it can.
 *
 * State lives in the truck's buffer. No allocation in a step.
 */

import { GEARBOX } from '../spec.ts'
import type { StateLayout, StateSlice } from './contracts.ts'
import { isRefusal, MAIN_L, MAIN_R } from './gearbox.ts'
import type { Gearbox } from './gearbox.ts'

/** The main collar's gear for a slot: plane −1, 0 or 1 and direction 1 (forwards) or −1 (back). */
export function slotGear(plane: number, dir: number) {
  if (plane < 0) return dir > 0 ? MAIN_R : MAIN_L
  return 2 + 2 * plane + (dir > 0 ? 0 : 1)
}

/** Where the hand pulls for a main collar gear: plane and direction. */
export function slotTarget(gear: number): { x: number; y: number } {
  if (gear === MAIN_R) return { x: -1, y: 1 }
  if (gear === MAIN_L) return { x: -1, y: -1 }
  if (gear >= 2 && gear <= 5) return { x: (gear - 2) >> 1, y: (gear - 2) % 2 === 0 ? 1 : -1 }
  return { x: 0, y: 0 }
}

/** The lever, switch and button positions for a gear 1 to 18 (or −1 to −4): what a driver selects. */
export function selection(gear: number): { main: number; range: number; split: number } {
  if (gear === 0) return { main: 0, range: 0, split: 0 }
  if (gear < 0) {
    const k = -gear - 1
    return { main: MAIN_R, range: k >> 1, split: k % 2 }
  }
  const split = (gear - 1) % 2
  if (gear <= 2) return { main: MAIN_L, range: 0, split }
  if (gear <= 10) return { main: 2 + ((gear - 3) >> 1), range: 0, split }
  return { main: 2 + ((gear - 11) >> 1), range: 1, split }
}

export interface LeverHand {
  leverX: number
  leverY: number
  leverForce: number
}

const X = 0
const Y = 1
const KICK = 2 // the main gear that refused the lever; 0 none
const WANT = 3
const SIZE = 4

const approach = (from: number, to: number, step: number) => (to > from ? Math.min(to, from + step) : Math.max(to, from - step))

export class Shifter {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SIZE)

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('shifter', SIZE)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  reset() { this.s.fill(0) }

  get x() { return this.s[X] }
  get y() { return this.s[Y] }
  /** The main gear the lever pushes the collar towards (0: neutral): the gearbox's `want`. */
  get want() { return this.s[WANT] }
  /** The gear of the slot the lever is in or heading along (for the match meter), 0 on the rail. */
  get heading() {
    const y = this.s[Y]
    if (Math.abs(y) <= GEARBOX.lever.rail) return 0
    return slotGear(Math.round(this.s[X]), y)
  }

  /** Puts the lever in a main gear's slot at once (with `Gearbox.setGear`). */
  setNow(gear: number) {
    const t = slotTarget(gear)
    this.s[X] = t.x
    this.s[Y] = t.y
    this.s[KICK] = 0
    this.s[WANT] = gear
  }

  /** Moves the lever by h towards the hand, as far as the gate and the gearbox let it. */
  step(h: number, hand: LeverHand, box: Gearbox) {
    const s = this.s
    const L = GEARBOX.lever
    const f = Math.min(1, Math.max(0, hand.leverForce))
    const tx = Math.min(1, Math.max(-1, hand.leverX))
    const ty = Math.min(1, Math.max(-1, hand.leverY))
    let x = s[X]
    let y = s[Y]

    if (isRefusal(box.event)) {
      s[KICK] = slotGear(Math.round(x), y)
      y = 0
    }
    // Until the hand lets go, heads back, or goes for another slot.
    if (s[KICK] && (f === 0 || Math.abs(ty) < L.engage || slotGear(Math.round(tx), ty) !== s[KICK])) s[KICK] = 0

    const move = L.speed * h * Math.min(1, 2 * f)
    if (f > 0) {
      if (Math.abs(y) <= L.rail) x = approach(x, tx, move)
      const plane = Math.round(x)
      if (Math.abs(x - plane) <= L.rail) {
        x = Math.abs(y) > L.rail ? plane : x
        // For a slot in another plane, first back to the rail (1 to 3, 2 to 4), then across.
        y = approach(y, Math.round(tx) === plane ? ty : 0, move)
      }
    } else if (Math.abs(y) < L.engage) {
      y = approach(y, 0, L.spring * h)
      if (Math.abs(y) <= L.rail) x = approach(x, 0, L.spring * h)
    }

    // What the collar allows: to the teeth until it is in; once in, held in until it comes out.
    const dir = y >= 0 ? 1 : -1
    const engaged = box.main.engaged
    let maxY = engaged ? 1 : L.engage
    if (s[KICK]) maxY = L.engage * 0.9
    if (Math.abs(y) > maxY) y = dir * maxY
    if (engaged && Math.abs(y) < L.engage) y = dir * L.engage
    s[X] = x
    s[Y] = y

    // The hand pulling back towards neutral (or across) asks the collar out, even while the lever is held.
    const plane = Math.round(x)
    const pulling = f > 0 && (Math.abs(ty) < L.engage || Math.sign(ty) !== dir || Math.round(tx) !== plane)
    s[WANT] = Math.abs(y) >= L.engage - 1e-9 && Math.abs(x - plane) <= L.rail && !pulling ? slotGear(plane, dir) : 0
  }
}
