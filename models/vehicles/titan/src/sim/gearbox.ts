/**
 * The Titan's 18-speed range-splitter gearbox (TRUCK.md 2.4, 3.3). No gear engages because a key said so: the lever only
 * pushes the main collar, the switch and button only preselect, and each collar goes in when the parts' speeds allow.
 *
 * **What turns** (four shafts here; the output's load comes from outside):
 *   0 input (with the countershafts and every main gear wheel)  ─ main dog (ratio main[k], R negative) ─
 *   1 mainshaft ─ range (synchronised: low 3.73, high 1) ─ 2 range shaft ─ splitter (synchronised dog: lo 1, hi 0.852) ─
 *   3 output (+ the load behind it: the truck on the bench, the driveline in the truck)
 * The four are bodies of a `ShaftSystem` (solve.ts): each engaged collar is a gear row, each moving range or splitter's cone
 * an implicit coupling. Standing alone (the phase 2 bench) the gearbox owns a system of its four shafts with the load at the
 * output; in the truck (driveline.ts, phase 3) it adds them to the driveline's one system, so the propshafts, differentials
 * and wheels behind it are solved with it. Shafts joined by engaged collars move as one (a collar going in shares their
 * momentum: a perfectly inelastic joining); the clutch's torque acts on the input, the clutch brake implicitly. The torque
 * each collar carries comes out of the same solve: it decides whether the main collar can be pulled out and whether the
 * splitter may move.
 *
 * **Rules** (3.3): the main collar is refused while the range moves (interlock); L only in low range; reverse only below
 * 2 km/h; the range shifts only with the main box in neutral, the splitter only when the torque through it breaks, both
 * only with air; the range not down to LOW at a speed that would overspeed the mainshaft (`rangeTooFast`). The clutch brake
 * (clutch.ts) acts only in neutral. Grinding and refusals wear the teeth of the gear tried (spec GEARBOX.wear), which
 * narrows its windows. All of it is the same at every help level.
 *
 * State lives in the truck's buffer (contracts.ts). No allocation in a step; the same inputs give the same results.
 */

import { AXLE_RATIO, CLUTCH, GEARBOX, TYRE, type MainGear } from '../spec.ts'
import { HOLD, type StateLayout, type StateSlice } from './contracts.ts'
import { CollarAction, Dog, DogPhase, SyncCollar } from './dog.ts'
import { ShaftSystem } from './solve.ts'
import { RPM } from './table.ts'

/** Main gears by the collar's number: 0 neutral, 1 L, 2 to 5 the lever's 1 to 4 (5 to 8 in high range), 6 R. */
export const MAIN_GEARS: readonly (MainGear | 'N')[] = ['N', 'L', 1, 2, 3, 4, 'R']
export const MAIN_L = 1
export const MAIN_R = 6

/** The main box's ratio for a collar number, signed (reverse turns the mainshaft backwards); 0 for neutral. */
export function mainRatio(gear: number) {
  if (gear <= 0) return 0
  const g = MAIN_GEARS[gear] as MainGear
  return gear === MAIN_R ? -GEARBOX.main[g] : GEARBOX.main[g]
}

export const RANGE_RATIO = [GEARBOX.range.low, GEARBOX.range.high] as const
export const SPLIT_RATIO = [GEARBOX.split.lo, GEARBOX.split.hi] as const

/** The gear number 1 to 18 (−1 to −4 reverse, 0 neutral) for a main collar, range and split. */
export function gearNumber(main: number, range: number, split: number) {
  if (main <= 0) return 0
  if (main === MAIN_R) return -(1 + split + 2 * range)
  if (main === MAIN_L) return 1 + split
  // Lever 1 to 4 (collar 2 to 5): low range gears 3 to 10, high range 11 to 18.
  return (range ? 10 : 2) + 2 * (main - 2) + 1 + split
}

/** Events, one per step at most (the most important), for messages and sounds. */
export const GearEvent = {
  none: 0,
  knock: 1,
  refused: 2,
  stuck: 3,
  rangeInterlock: 4,
  lowRangeOnly: 5,
  reverseMoving: 6,
  splitWaiting: 7,
  airLow: 8,
  collarIn: 9,
  rangeShifted: 10,
  splitShifted: 11,
  collarOut: 12,
  /** The synchronised main box (Realistic): the clutch was up, or the gear too low for the speed. */
  syncClutch: 13,
  syncFast: 14,
  /** LOW range asked for at a speed that would overspeed the mainshaft. */
  rangeFast: 15,
} as const

/** The most important event with something to say to the driver among a body step's (truck.ts `gearEvents`, a bit each); 0 none. */
export function gearNews(bits: number) {
  let best = 0
  for (let e = 1; bits >> e; e++) if (bits & (1 << e) && GEAR_MESSAGES[e] && rank(e) > rank(best)) best = e
  return best
}
/** The main collar was pushed back out, and the lever with it. */
export const isRefusal = (e: number) => e === GearEvent.refused || e === GearEvent.syncClutch || e === GearEvent.syncFast

/** Short messages in the car's style, saying what to do. */
export const GEAR_MESSAGES: Record<number, string> = {
  [GearEvent.knock]: 'Grinding! Match the revs: on the way up wait for them to fall, on the way down blip the accelerator in neutral.',
  [GearEvent.refused]: 'Refused: the speeds were too far apart. Back to neutral, match the revs, then try again.',
  [GearEvent.stuck]: 'Stuck in gear: ease off the accelerator or press the clutch.',
  [GearEvent.rangeInterlock]: 'Wait for the range to change before selecting a gear.',
  [GearEvent.lowRangeOnly]: 'LO is only in LOW range: put the range switch down.',
  [GearEvent.reverseMoving]: 'Stop before selecting reverse.',
  [GearEvent.splitWaiting]: 'Splitter waiting: lift the accelerator a moment (coasting, touch it).',
  [GearEvent.syncClutch]: 'The gear would not go in: clutch right down, change gear, then let the clutch up.',
  [GearEvent.syncFast]: 'Too fast for that gear: slow down first, or pick a higher one.',
  [GearEvent.airLow]: 'Not enough air to shift the range or splitter.',
  [GearEvent.rangeFast]: 'Too fast for LOW range: slow down first, or put the range switch back to HIGH.',
}

/** The same at Ultra Realistic: what happened, not what to do about it (that is the diagnostics', ui/ShiftDiagnostics.tsx). */
export const ULTRA_GEAR_MESSAGES: Record<number, string> = {
  [GearEvent.knock]: 'Grinding.',
  [GearEvent.refused]: 'Missed: kicked back to neutral.',
  [GearEvent.stuck]: 'The lever will not come out.',
  [GearEvent.rangeInterlock]: 'The range is still moving.',
  [GearEvent.lowRangeOnly]: 'LO is locked out in HIGH range.',
  [GearEvent.reverseMoving]: 'Reverse is locked out on the move.',
  [GearEvent.airLow]: 'Not enough air to shift the range or splitter.',
  [GearEvent.rangeFast]: 'Too fast for LOW range.',
}

/** What the gearbox is given each step. */
export interface GearboxInputs {
  /** Torque the clutch passes to the input shaft, N·m. */
  clutchTorque: number
  /** The clutch brake's friction capacity on the input shaft, N·m (clutch.ts `brakeCapacity`, with `neutral`). */
  clutchBrake: number
  /** The main gear the lever pushes towards (shifter.ts `want`): 0 neutral, else a MAIN_GEARS index. */
  want: number
  /** Range switch (0 low, 1 high) and splitter button (0 lo, 1 hi): preselections. */
  range: number
  split: number
  /** Air pressure for the range and splitter cylinders, bar. */
  air: number
  /** The main gear of the slot the lever is in or heading along (shifter.ts `heading`), for the match meter; 0 none. */
  heading: number
  /** 1: the main box is synchronised (the help level Realistic); absent or 0: bare dogs. */
  synchro?: number
  /** 1: the clutch joins the engine to the input shaft, which no synchroniser can then bring to a gear's speed. */
  clutchUp?: number
}

/** The load behind the output shaft: inertia, torque and implicit friction (as contracts.ts `WheelLoads`), at the output. */
export interface OutputLoad {
  inertia: number
  torque: number
  stiff: number
}

// State slots (the shafts' speeds live in the ShaftSystem's own slice).
const T_MAIN = 0 // torque through the main collar, N·m at the input
const T_SPLIT = 1 // torque through the splitter, N·m at the input
const EVENT = 2
const MATCH = 3 // speed across the teeth of the gear the lever heads for, rpm (signed: + the mainshaft side faster)
const ENGAGED_AT = 4 // speed across the teeth when a collar last went in, rpm (for the tests: never over the clean window)
const WEAR = 5 // wear of each main gear's dog teeth, 0 to 1, by the collar's number (WEAR + 0 unused)
const SIZE = WEAR + 7

const J = [CLUTCH.inputInertia, GEARBOX.inertia.mainshaft, GEARBOX.inertia.range, GEARBOX.inertia.output] as const
const REVERSE_OMEGA = ((GEARBOX.reverseKmh / 3.6) / TYRE.rollingRadius) * AXLE_RATIO // at the output

/** The gearbox's four shafts as bodies of its ShaftSystem. */
export interface GearboxBodies {
  input: number
  main: number
  range: number
  output: number
}

export class Gearbox {
  readonly slice: StateSlice
  readonly main: Dog
  readonly range: SyncCollar
  readonly split: SyncCollar
  /** The system its shafts are solved in: its own, or the driveline's. */
  readonly sys: ShaftSystem
  readonly body: GearboxBodies
  private readonly own: boolean
  private readonly rowMain: number
  private readonly rowRange: number
  private readonly rowSplit: number
  private readonly coneMain: number
  private readonly coneRange: number
  private readonly coneSplit: number
  private s: Float64Array = new Float64Array(SIZE)
  /** This step's most important event so far (scratch, not state). */
  private ev = 0

  /**
   * Standing alone, the gearbox makes its own system of four shafts (the load comes in at `step`). Given a system still
   * being built (the driveline's), it adds its shafts, collars and cones to that one, input first, and the owner seals,
   * binds and solves it (`prepare` before, `finish` after).
   */
  constructor(layout: StateLayout, sys?: ShaftSystem) {
    this.slice = layout.reserve('gearbox', SIZE)
    this.main = new Dog(layout, 'gearbox.main')
    this.range = new SyncCollar(layout, 'gearbox.range', GEARBOX.rangeTime)
    this.split = new SyncCollar(layout, 'gearbox.split', GEARBOX.splitTime)
    this.own = !sys
    const y = sys ?? new ShaftSystem('gearbox.shafts')
    this.sys = y
    this.body = {
      input: y.addBody('gearbox input', J[0]),
      main: y.addBody('mainshaft', J[1]),
      range: y.addBody('range shaft', J[2]),
      output: y.addBody('gearbox output', J[3]),
    }
    const b = this.body
    this.rowMain = y.addGear('main collar', b.input, b.main, 1, false)
    this.rowRange = y.addGear('range', b.main, b.range, RANGE_RATIO[0])
    this.rowSplit = y.addGear('splitter', b.range, b.output, SPLIT_RATIO[0])
    this.coneMain = y.addCoupling('main cone', b.input, b.main)
    this.coneRange = y.addCoupling('range cone', b.main, b.range, RANGE_RATIO[0])
    this.coneSplit = y.addCoupling('splitter cone', b.range, b.output, SPLIT_RATIO[0])
    if (this.own) y.seal(layout)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
    this.main.bind(layout, buffer)
    this.range.bind(layout, buffer)
    this.split.bind(layout, buffer)
    if (this.own) this.sys.bind(layout, buffer)
  }

  reset() {
    this.s.fill(0)
    this.main.reset()
    this.range.reset()
    this.split.reset()
    const w = this.sys.omega, b = this.body
    w[b.input] = w[b.main] = w[b.range] = w[b.output] = 0
    this.sys.invalidate()
  }

  /** Shaft speeds, rad/s. */
  get input() { return this.sys.omega[this.body.input] }
  set input(w: number) { this.sys.omega[this.body.input] = w }
  get mainshaft() { return this.sys.omega[this.body.main] }
  get rangeShaft() { return this.sys.omega[this.body.range] }
  get output() { return this.sys.omega[this.body.output] }
  /** The main box is in neutral (its collar fully out): the clutch brake may act, the range may shift. */
  get neutral() { return this.main.out }
  /** Gear number 1 to 18, −1 to −4 reverse, 0 when any section is out (neutral, or the range or splitter moving). */
  get gear() {
    if (!this.main.engaged || this.range.shifting || this.split.shifting) return 0
    return gearNumber(this.main.gear, this.range.actual, this.split.actual)
  }
  /** Overall ratio, input to output, signed; 0 when nothing passes. */
  get ratio() {
    if (!this.main.engaged || this.range.shifting || this.split.shifting) return 0
    return mainRatio(this.main.gear) * RANGE_RATIO[this.range.actual] * SPLIT_RATIO[this.split.actual]
  }
  get torqueMain() { return this.s[T_MAIN] }
  get torqueSplit() { return this.s[T_SPLIT] }
  get event() { return this.s[EVENT] }
  /** Speed across the teeth of the gear the lever heads for, rpm: the match meter. */
  get match() { return this.s[MATCH] }
  /** Speed across the teeth when a collar (main, range or splitter) last went in, rpm. */
  get engagedAt() { return this.s[ENGAGED_AT] }

  /**
   * Puts the box in a gear 1 to 18 (or −1 to −4) at once with every shaft turning with the output at `outputOmega`
   * (a test's or a drive's start); 0 for neutral with the input at `outputOmega` too.
   */
  setGear(gear: number, outputOmega = 0) {
    let main = 0, range = 0, split = 0
    if (gear < 0) {
      main = MAIN_R
      const k = -gear - 1
      split = k % 2
      range = k >> 1
    } else if (gear > 0) {
      split = (gear - 1) % 2
      if (gear <= 2) main = MAIN_L
      else if (gear <= 10) main = 2 + ((gear - 3) >> 1)
      else {
        main = 2 + ((gear - 11) >> 1)
        range = 1
      }
    }
    this.main.engageNow(main)
    this.range.setNow(range)
    this.split.setNow(split)
    const w = this.sys.omega, b = this.body
    w[b.output] = outputOmega
    w[b.range] = outputOmega * SPLIT_RATIO[split]
    w[b.main] = w[b.range] * RANGE_RATIO[range]
    w[b.input] = main ? w[b.main] * mainRatio(main) : outputOmega
    this.setRows()
    this.sys.invalidate()
  }

  /** Wear of a main gear's dog teeth, 0 new to 1 worn out. */
  wear(gear: number) { return this.s[WEAR + gear] }
  /** The most worn main gear (a MAIN_GEARS index). */
  get mostWorn() {
    let g = 1
    for (let k = 2; k <= MAIN_R; k++) if (this.s[WEAR + k] > this.s[WEAR + g]) g = k
    return g
  }

  /** LOW range now would turn the mainshaft faster than it may (spec GEARBOX.rangeLowMax). */
  get rangeTooFast() {
    return this.range.actual === 1 && !this.range.shifting && Math.abs(this.rangeShaft) * RANGE_RATIO[0] * RPM > GEARBOX.rangeLowMax
  }

  /** Speed across the main collar's teeth for a gear, rpm (signed). */
  mainDelta(gear: number) {
    const k = mainRatio(gear)
    return k === 0 ? 0 : (this.mainshaft - this.input / k) * RPM
  }

  /** Speed across the range's teeth for a position, rpm (signed). */
  rangeDelta(position: number) {
    return (this.mainshaft - RANGE_RATIO[position] * this.rangeShaft) * RPM
  }

  /** Speed across the splitter's teeth for a position, rpm (signed). */
  splitDelta(position: number) {
    return (this.rangeShaft - SPLIT_RATIO[position] * this.output) * RPM
  }

  /** One step standing alone, with the load behind the output (inertia, torque, and friction as a rate). */
  step(h: number, i: GearboxInputs, load: OutputLoad) {
    const y = this.sys, o = this.body.output
    y.clearLoads()
    y.setInertia(o, J[3] + load.inertia)
    this.prepare(h, i)
    y.torque[o] += load.torque - load.stiff * y.omega[o]
    y.stiff[o] += load.stiff
    y.solve(h)
    this.finish()
  }

  /**
   * Before the system's solve: the collars' rules and moves (a grinding knock is applied at once), the rows and cones for
   * this step, the clutch's torque and the clutch brake on the input. The owner has cleared the system's loads.
   */
  prepare(h: number, i: GearboxInputs) {
    const s = this.s
    this.ev = GearEvent.none

    // The main collar.
    const want = i.want
    const airOk = i.air >= GEARBOX.rangeMinBar
    const rangeFast = i.range === 0 && this.rangeTooFast
    const rangeMoving = this.range.shifting || (this.main.out && airOk && i.range !== this.range.actual)
    let blockedBy: number = GearEvent.none
    if (want !== 0 && !this.main.engaged) {
      if (rangeMoving && want !== this.main.gear) blockedBy = rangeFast ? GearEvent.rangeFast : GearEvent.rangeInterlock
      else if (want === MAIN_L && (this.range.actual === 1 || this.range.shifting)) blockedBy = GearEvent.lowRangeOnly
      else if (want === MAIN_R && Math.abs(this.output) > REVERSE_OMEGA) blockedBy = GearEvent.reverseMoving
    }
    const delta = want ? Math.abs(this.mainDelta(want)) : 0
    s[MATCH] = i.heading ? this.mainDelta(i.heading) : 0
    // Synchronised (Realistic): a cone brings the input to the gear's speed; one that would spin it too fast is refused at once.
    const sync = GEARBOX.synchro
    const tooFast = !!i.synchro && want !== 0 && Math.abs(this.mainshaft * mainRatio(want)) * RPM > sync.maxInput
    const syncFor = !i.synchro ? 0 : tooFast ? GEARBOX.dog.travel : sync.limit
    const a = this.main.step(h, want, delta, s[T_MAIN], blockedBy !== GearEvent.none, syncFor, GEARBOX.wear.narrow * s[WEAR + want])
    if (a === CollarAction.engaged) {
      this.raise(GearEvent.collarIn)
      s[ENGAGED_AT] = delta
    }
    else if (a === CollarAction.released) this.raise(GearEvent.collarOut)
    else if (a === CollarAction.knock) {
      this.raise(GearEvent.knock)
      this.knock(want)
      this.wearBy(want, GEARBOX.wear.knock * (delta / GEARBOX.dog.grind))
    } else if (a === CollarAction.refused) {
      this.raise(!i.synchro ? GearEvent.refused : tooFast ? GearEvent.syncFast : GearEvent.syncClutch)
      if (!i.synchro) this.wearBy(want, GEARBOX.wear.refusal * Math.min(1, delta / 1000))
    }
    else if (a === CollarAction.stuck) this.raise(GearEvent.stuck)
    else if (a === CollarAction.blocked) this.raise(blockedBy)

    // The range: only with the main box in neutral, and air, and not down to LOW too fast.
    const rd = Math.abs(this.rangeDelta(i.range))
    const r = this.range.step(h, i.range, this.main.out && airOk && !rangeFast, rd)
    if (r === CollarAction.engaged) {
      this.raise(GearEvent.rangeShifted)
      s[ENGAGED_AT] = rd
    }
    else if (r === CollarAction.waiting && this.main.out) this.raise(airOk ? GearEvent.rangeFast : GearEvent.airLow)

    // The splitter: when the torque through it breaks, and air.
    const splitAir = i.air >= GEARBOX.splitMinBar
    const free = Math.abs(s[T_SPLIT]) < GEARBOX.splitTorque
    const sd = Math.abs(this.splitDelta(i.split))
    const p = this.split.step(h, i.split, free && splitAir, sd)
    if (p === CollarAction.engaged) {
      this.raise(GearEvent.splitShifted)
      s[ENGAGED_AT] = sd
    }
    else if (p === CollarAction.waiting) this.raise(splitAir ? GearEvent.splitWaiting : GearEvent.airLow)

    this.setRows()
    // The cones of a moving range or splitter, implicit (they are stiff through the range's 3.73): each a friction torque
    // t(rel) between its two sides at the new ratio, linearised about now: t = t0 + k·(rel_new − rel0).
    const y = this.sys, b = this.body
    if (i.synchro && !i.clutchUp && !tooFast && this.main.atTeeth) this.cone(this.coneMain, b.input, b.main, mainRatio(want), sync.torque, sync.slipScale)
    if (this.range.shifting) this.cone(this.coneRange, b.main, b.range, RANGE_RATIO[this.range.target], GEARBOX.cone.range)
    if (this.split.shifting) this.cone(this.coneSplit, b.range, b.output, SPLIT_RATIO[this.split.target], GEARBOX.cone.split)
    const rate = i.clutchBrake / Math.max(Math.abs(this.input), HOLD)
    y.torque[b.input] += i.clutchTorque - rate * this.input
    y.stiff[b.input] += rate
  }

  /** After the system's solve: the torque each collar carried (for the next step's rules), and the step's event. */
  finish() {
    const s = this.s, y = this.sys
    // The input passes −λ into the main collar; the range shaft passes −λ into the splitter.
    s[T_MAIN] = this.main.engaged ? -y.lambda[this.rowMain] : 0
    // The splitter's torque referred to the input through whatever is joined ahead of it.
    const ahead = Math.abs((this.main.engaged ? mainRatio(this.main.gear) : 1) * (this.range.shifting ? 1 : RANGE_RATIO[this.range.actual]))
    s[T_SPLIT] = this.split.shifting ? 0 : -y.lambda[this.rowSplit] / Math.max(ahead, 1e-9)
    s[EVENT] = this.ev
  }

  /** The rows for the collars as they are now: an engaged collar is a gear; a moving range or splitter passes nothing. */
  private setRows() {
    const y = this.sys
    y.setActive(this.rowMain, this.main.engaged)
    if (this.main.engaged) y.setRatio(this.rowMain, mainRatio(this.main.gear))
    y.setActive(this.rowRange, !this.range.shifting)
    y.setRatio(this.rowRange, RANGE_RATIO[this.range.actual])
    y.setActive(this.rowSplit, !this.split.shifting)
    y.setRatio(this.rowSplit, SPLIT_RATIO[this.split.actual])
  }

  private cone(coupling: number, a: number, b: number, r: number, cap: number, scale: number = GEARBOX.cone.slipScale) {
    const w = this.sys.omega
    const rel = w[a] - r * w[b]
    const th = Math.tanh(rel / scale)
    const k = (cap / scale) * (1 - th * th)
    this.sys.setCoupling(coupling, r, cap * th - k * rel, k)
  }

  private wearBy(gear: number, by: number) {
    this.s[WEAR + gear] = Math.min(1, this.s[WEAR + gear] + by)
  }

  private raise(e: number) {
    if (rank(e) > rank(this.ev)) this.ev = e
  }

  /**
   * A grinding knock: the teeth's tips bring the two sides' speeds `knock` of the way closer, the impulse shared by the
   * inertia on each side (with everything joined to it: the truck behind the output, or only the shafts up to a propshaft).
   */
  private knock(gear: number) {
    const k = mainRatio(gear)
    const y = this.sys, b = this.body
    this.setRows()
    // u = ω_main − ω_input / k, the speed across the teeth (at the mainshaft).
    const rel = this.mainshaft - this.input / k
    const mob = y.mobility(b.main, 1, b.input, -1 / k)
    y.impulse(b.main, 1, b.input, -1 / k, (-GEARBOX.dog.knock * rel) / mob)
  }
}

/** Which event wins when two happen in one step: failures over clunks, clunks over nothing. */
function rank(e: number) {
  switch (e) {
    case GearEvent.refused:
    case GearEvent.syncClutch:
    case GearEvent.syncFast: return 9
    case GearEvent.stuck: return 8
    case GearEvent.knock: return 7
    case GearEvent.reverseMoving:
    case GearEvent.lowRangeOnly:
    case GearEvent.rangeFast:
    case GearEvent.rangeInterlock: return 6
    case GearEvent.airLow: return 5
    case GearEvent.splitWaiting: return 4
    case GearEvent.collarIn: return 3
    case GearEvent.rangeShifted:
    case GearEvent.splitShifted: return 2
    case GearEvent.collarOut: return 1
    default: return 0
  }
}

export { DogPhase }
