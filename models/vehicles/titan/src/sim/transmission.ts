/**
 * The transmission as a driver thinks of it: a state machine read from the gearbox's parts, the gear asked for apart from the
 * gear that is in, and a judge of each shift.
 *
 * **State** (`transmission`): neutral, engaged or shifting, and while shifting the step it is at. It is worked out from where the
 * collars, shafts and lever are (gearbox.ts, dog.ts, shifter.ts); it never moves them, so it cannot put the box in a gear, and no
 * timer decides a shift.
 *
 *     engaged ──lever pulled, teeth loaded──▶ held ──torque off──▶ neutral ──▶ range (if preselected) ──▶ meshing ⇄ grinding ──▶ engaged
 *     engaged ──splitter preselected, torque broken──▶ split ──▶ engaged               refused: back to neutral ◀──┘
 *
 * **Requested** (`requestedGear`): the slot the lever is in or heads for, with the range switch and splitter button as the driver
 * has set them. **Engaged** is `Gearbox.gear`. They differ while a preselection waits.
 *
 * **The judge** (`ShiftJudge`): how each shift was done, from the clutch, the shafts and the teeth as they were: a double clutch, a
 * float (no clutch), a single clutch; the speed left across the teeth; knocks, refusals, a blip; and for a split, whether the
 * accelerator came back before it was over. It lives in the truck's state buffer, so the page reads it from the physics worker's
 * frames and a replay shows it again. No allocation in a step.
 */

import { clutchEngagement } from './clutch.ts'
import type { StateLayout, StateSlice } from './contracts.ts'
import { DogPhase } from './dog.ts'
import { GearEvent, gearNumber, type Gearbox } from './gearbox.ts'
import { RPM } from './table.ts'
import type { Truck } from './truck.ts'

export const TransState = { neutral: 0, engaged: 1, shifting: 2 } as const
/** Where a shift is. `held`: the lever pulls but the loaded teeth hold; `waiting`: the lever is at the gate, the box's rules hold it. */
export const ShiftStep = { none: 0, held: 1, range: 2, waiting: 3, meshing: 4, grinding: 5, split: 6 } as const

export const STEP_NAMES = ['', 'held by torque', 'range changing', 'waiting', 'synchronising', 'grinding', 'splitting'] as const

/** The state and step, as one number: `state + 4 · step` (no allocation; `transState` and `transStep` take it apart). */
export function transmission(t: Truck): number {
  const box = t.gearbox, main = box.main
  const S = TransState, P = ShiftStep
  if (main.engaged) {
    if (box.split.shifting) return S.shifting + 4 * P.split
    return t.shifter.want !== main.gear ? S.shifting + 4 * P.held : S.engaged
  }
  if (box.range.shifting) return S.shifting + 4 * P.range
  if (main.phase === DogPhase.grinding) return S.shifting + 4 * P.grinding
  if (main.phase === DogPhase.moving) return S.shifting + 4 * P.meshing
  if (t.shifter.want !== 0) return S.shifting + 4 * P.waiting
  return S.neutral
}
export const transState = (n: number) => n % 4
export const transStep = (n: number) => n >> 2

/** What the dashboard says of it. */
export function transText(n: number) {
  const s = transState(n)
  return s === TransState.neutral ? 'Neutral' : s === TransState.engaged ? 'Engaged' : `Shifting: ${STEP_NAMES[transStep(n)]}`
}

/** The gear the driver's lever, range switch and splitter button ask for, 1 to 18 (−1 to −4 reverse), 0 neutral. */
export function requestedGear(t: Truck) {
  const box = t.gearbox, c = t.drive
  return gearNumber(t.shifter.heading || (box.main.engaged ? box.main.gear : 0), c.range, c.split)
}

/** How a shift was done. */
export const Technique = { none: 0, double: 1, float: 2, single: 3, mixed: 4, standstill: 5, split: 6 } as const
export const TECHNIQUE_NAMES = ['', 'Double clutch', 'Float', 'Single clutch', 'Clutch half used', 'From rest', 'Split'] as const

/** Under this share of its clamp the clutch counts as down; over this one, as up. */
const DOWN = 0.02
const UP = 0.5
/** An output shaft slower than this, rpm, is a standstill. */
const REST_RPM = 15
/** The revs risen by this in neutral are a blip, rpm. */
const BLIP_RPM = 80
/** The accelerator pressed again as far as this before the splitter is in is too early (still coming up, or held light, is not). */
const EARLY_THROTTLE = 0.15

// The shift in hand.
const IN = 0 // the main gear in last step
const SPLITTING = 1
const FROM = 2 // the gear it left, 0 from neutral
const TIME = 3 // since then, s
const DOWN_OUT = 4 // the clutch was down as it came out
const UP_NEUTRAL = 5 // and came up in neutral
const EVER_DOWN = 6
const KNOCKS = 7
const REFUSALS = 8
const LOW_RPM = 9 // the lowest revs so far, and the most they have risen from it
const RISE = 10
const EARLY = 11
const LAST_GEAR = 12 // the last whole gear in
const LOW_THROTTLE = 13 // the least accelerator so far in a split
// The last one finished.
const RESULT = 14
const COUNT = RESULT
const R_FROM = RESULT + 1
const R_TO = RESULT + 2
const R_TECHNIQUE = RESULT + 3
const R_ERROR = RESULT + 4
const R_KNOCKS = RESULT + 5
const R_REFUSALS = RESULT + 6
const R_TIME = RESULT + 7
const R_BLIP = RESULT + 8
const R_EARLY = RESULT + 9
const SIZE = RESULT + 10

export class ShiftJudge {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SIZE)

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('shifts', SIZE)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  /** The truck put somewhere: no shift in hand, none judged. */
  reset(box: Gearbox) {
    this.s.fill(0)
    this.s[IN] = box.main.engaged ? box.main.gear : 0
    this.s[LAST_GEAR] = box.gear
  }

  /** Shifts judged so far (a new number: a new result to show). */
  get count() { return this.s[COUNT] }
  get from() { return this.s[R_FROM] }
  get to() { return this.s[R_TO] }
  get technique() { return this.s[R_TECHNIQUE] }
  /** Speed left across the teeth as it went in, rpm. */
  get error() { return this.s[R_ERROR] }
  get knocks() { return this.s[R_KNOCKS] }
  get refusals() { return this.s[R_REFUSALS] }
  get time() { return this.s[R_TIME] }
  get blipped() { return this.s[R_BLIP] > 0 }
  get early() { return this.s[R_EARLY] > 0 }
  /** The gear the box was last whole in: what the driver shifts from while in neutral. */
  get lastGear() { return this.s[LAST_GEAR] }

  /** After a body step's driveline sub-steps. `events`: the gearbox's in them (truck.ts `gearEvents`). */
  step(h: number, box: Gearbox, pedal: number, throttle: number, rpm: number, events: number) {
    const s = this.s
    const engaged = box.main.engaged ? box.main.gear : 0
    const clamp = clutchEngagement(pedal)
    s[TIME] += h
    if (engaged !== s[IN]) {
      // Out of the old gear (a new one straight after, between two body steps, is out and in).
      if (s[IN] !== 0) this.open(s[LAST_GEAR], clamp, rpm)
      if (engaged !== 0) this.close(box, engaged, clamp)
      s[IN] = engaged
    }
    if (engaged === 0) {
      if (clamp < DOWN) s[EVER_DOWN] = 1
      else if (clamp > UP) s[UP_NEUTRAL] = 1
      if (events & (1 << GearEvent.knock)) s[KNOCKS]++
      if (events & ((1 << GearEvent.refused) | (1 << GearEvent.syncClutch) | (1 << GearEvent.syncFast))) s[REFUSALS]++
      s[LOW_RPM] = Math.min(s[LOW_RPM], rpm)
      s[RISE] = Math.max(s[RISE], rpm - s[LOW_RPM])
    }
    // A split in gear.
    const splitting = engaged !== 0 && box.split.shifting ? 1 : 0
    if (splitting) {
      if (!s[SPLITTING]) {
        this.open(s[LAST_GEAR], clamp, rpm)
        s[LOW_THROTTLE] = throttle
      }
      s[LOW_THROTTLE] = Math.min(s[LOW_THROTTLE], throttle)
      if (throttle > EARLY_THROTTLE && throttle > s[LOW_THROTTLE] + 0.05) s[EARLY] = 1
    }
    if (!splitting && s[SPLITTING] && engaged !== 0) this.result(box.gear, Technique.split, box.engagedAt)
    s[SPLITTING] = splitting
    if (box.gear !== 0) s[LAST_GEAR] = box.gear
  }

  private open(from: number, clamp: number, rpm: number) {
    const s = this.s
    s[FROM] = from
    s[TIME] = s[UP_NEUTRAL] = s[KNOCKS] = s[REFUSALS] = s[RISE] = s[EARLY] = 0
    s[DOWN_OUT] = s[EVER_DOWN] = clamp < DOWN ? 1 : 0
    s[LOW_RPM] = rpm
  }

  private close(box: Gearbox, engaged: number, clamp: number) {
    const s = this.s, T = Technique
    const down = clamp < DOWN
    const technique = Math.abs(box.output) * RPM < REST_RPM ? T.standstill
      : !s[EVER_DOWN] && !down ? T.float
      : s[DOWN_OUT] && down ? (s[UP_NEUTRAL] ? T.double : T.single)
      : T.mixed
    // The range and splitter are in by now or on their way: the gear by where they are going.
    const range = box.range.shifting ? box.range.target : box.range.actual
    const split = box.split.shifting ? box.split.target : box.split.actual
    this.result(gearNumber(engaged, range, split), technique, box.engagedAt)
    // The next one, if the box was in neutral from the start (no gear left).
    s[FROM] = 0
  }

  private result(to: number, technique: number, error: number) {
    const s = this.s
    s[COUNT]++
    s[R_FROM] = s[FROM]
    s[R_TO] = to
    s[R_TECHNIQUE] = technique
    s[R_ERROR] = Math.abs(error)
    s[R_KNOCKS] = s[KNOCKS]
    s[R_REFUSALS] = s[REFUSALS]
    s[R_TIME] = s[TIME]
    s[R_BLIP] = s[RISE] > BLIP_RPM ? 1 : 0
    s[R_EARLY] = s[EARLY]
    s[KNOCKS] = s[REFUSALS] = s[EVER_DOWN] = s[UP_NEUTRAL] = s[DOWN_OUT] = 0
  }
}
