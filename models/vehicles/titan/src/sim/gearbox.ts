/**
 * The Titan's 18-speed range-splitter gearbox (TRUCK.md 2.4, 3.3). No gear engages because a key said so: the lever only
 * pushes the main collar, the switch and button only preselect, and each collar goes in when the parts' speeds allow.
 *
 * **What turns** (four shafts here; the output's load comes from outside):
 *   0 input (with the countershafts and every main gear wheel)  ─ main dog (ratio main[k], R negative) ─
 *   1 mainshaft ─ range (synchronised: low 3.73, high 1) ─ 2 range shaft ─ splitter (synchronised dog: lo 1, hi 0.852) ─
 *   3 output (+ the load behind it: the truck on the bench, the driveline in the truck)
 * Each step the shafts joined by engaged collars move as one (their momentum shared, so a collar going in is a perfectly
 * inelastic joining); the clutch's torque acts on the input, the clutch brake and the load's friction implicitly, a moving
 * range or splitter's cone drags its two sides towards the new ratio. The torque each collar carries comes out of the same
 * solve: it decides whether the main collar can be pulled out and whether the splitter may move.
 *
 * **Rules** (3.3): the main collar is refused while the range moves (interlock); L only in low range; reverse only below
 * 2 km/h; the range shifts only with the main box in neutral, the splitter only when the torque through it breaks, both
 * only with air. The clutch brake (clutch.ts) acts only in neutral.
 *
 * State lives in the truck's buffer (contracts.ts). No allocation in a step; the same inputs give the same results.
 */

import { AXLE_RATIO, CLUTCH, GEARBOX, TYRE, type MainGear } from '../spec.ts'
import { HOLD, type StateLayout, type StateSlice } from './contracts.ts'
import { CollarAction, Dog, DogPhase, SyncCollar } from './dog.ts'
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
} as const

/** Short messages in the car's style, saying what to do. */
export const GEAR_MESSAGES: Record<number, string> = {
  [GearEvent.knock]: 'Grinding! Match the revs: on the way up wait for them to fall, on the way down blip the accelerator in neutral.',
  [GearEvent.refused]: 'Refused: the speeds were too far apart. Back to neutral, match the revs, then try again.',
  [GearEvent.stuck]: 'Stuck in gear: ease off the accelerator or press the clutch.',
  [GearEvent.rangeInterlock]: 'Wait for the range to change before selecting a gear.',
  [GearEvent.lowRangeOnly]: 'L is only in low range: put the range switch down.',
  [GearEvent.reverseMoving]: 'Stop before selecting reverse.',
  [GearEvent.splitWaiting]: 'Splitter waiting: lift the accelerator a moment.',
  [GearEvent.airLow]: 'Not enough air to shift the range or splitter.',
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
}

/** The load behind the output shaft: inertia, torque and implicit friction (as contracts.ts `WheelLoads`), at the output. */
export interface OutputLoad {
  inertia: number
  torque: number
  stiff: number
}

// State slots.
const W = 0 // 4 shaft speeds, rad/s: input, mainshaft, range shaft, output
const T_MAIN = 4 // torque through the main collar, N·m at the input
const T_SPLIT = 5 // torque through the splitter, N·m at the input
const EVENT = 6
const MATCH = 7 // speed across the teeth of the gear the lever heads for, rpm (signed: + the mainshaft side faster)
const ENGAGED_AT = 8 // speed across the teeth when a collar last went in, rpm (for the tests: never over the clean window)
const SIZE = 9

const J = [CLUTCH.inputInertia, GEARBOX.inertia.mainshaft, GEARBOX.inertia.range, GEARBOX.inertia.output] as const
const REVERSE_OMEGA = ((GEARBOX.reverseKmh / 3.6) / TYRE.rollingRadius) * AXLE_RATIO // at the output

export class Gearbox {
  readonly slice: StateSlice
  readonly main: Dog
  readonly range: SyncCollar
  readonly split: SyncCollar
  private s: Float64Array = new Float64Array(SIZE)
  // Scratch for the solve (fixed size, reused: no allocation in a step).
  private readonly g = new Float64Array(3)
  private readonly joined = new Uint8Array(3)
  private readonly c = new Float64Array(4)
  private readonly tq = new Float64Array(4)
  private readonly st = new Float64Array(4)
  private readonly jj = new Float64Array(4)
  private readonly old = new Float64Array(4)
  private readonly lead = new Int8Array(4)
  /** This step's most important event so far (scratch, not state). */
  private ev = 0
  private readonly row = new Int8Array(4)
  private readonly A = new Float64Array(16)
  private readonly rhs = new Float64Array(4)
  private readonly coneOn = new Uint8Array(2)
  private readonly coneRatio = new Float64Array(2)
  private readonly coneT0 = new Float64Array(2)
  private readonly coneK = new Float64Array(2)
  private readonly coneRel = new Float64Array(2)

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('gearbox', SIZE)
    this.main = new Dog(layout, 'gearbox.main')
    this.range = new SyncCollar(layout, 'gearbox.range', GEARBOX.rangeTime)
    this.split = new SyncCollar(layout, 'gearbox.split', GEARBOX.splitTime)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
    this.main.bind(layout, buffer)
    this.range.bind(layout, buffer)
    this.split.bind(layout, buffer)
  }

  reset() {
    this.s.fill(0)
    this.main.reset()
    this.range.reset()
    this.split.reset()
  }

  /** Shaft speeds, rad/s. */
  get input() { return this.s[W] }
  set input(w: number) { this.s[W] = w }
  get mainshaft() { return this.s[W + 1] }
  get rangeShaft() { return this.s[W + 2] }
  get output() { return this.s[W + 3] }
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
    const s = this.s
    s[W + 3] = outputOmega
    s[W + 2] = outputOmega * SPLIT_RATIO[split]
    s[W + 1] = s[W + 2] * RANGE_RATIO[range]
    s[W] = main ? s[W + 1] * mainRatio(main) : outputOmega
  }

  /** Speed across the main collar's teeth for a gear, rpm (signed). */
  mainDelta(gear: number) {
    const k = mainRatio(gear)
    return k === 0 ? 0 : (this.s[W + 1] - this.s[W] / k) * RPM
  }

  /** Speed across the range's teeth for a position, rpm (signed). */
  rangeDelta(position: number) {
    return (this.s[W + 1] - RANGE_RATIO[position] * this.s[W + 2]) * RPM
  }

  /** Speed across the splitter's teeth for a position, rpm (signed). */
  splitDelta(position: number) {
    return (this.s[W + 2] - SPLIT_RATIO[position] * this.s[W + 3]) * RPM
  }

  step(h: number, i: GearboxInputs, load: OutputLoad) {
    const s = this.s
    this.ev = GearEvent.none
    const jj = this.jj
    for (let b = 0; b < 4; b++) jj[b] = J[b]
    jj[3] += load.inertia

    // The main collar.
    const want = i.want
    const airOk = i.air >= GEARBOX.rangeMinBar
    const rangeMoving = this.range.shifting || (this.main.out && airOk && i.range !== this.range.actual)
    let blockedBy: number = GearEvent.none
    if (want !== 0 && !this.main.engaged) {
      if (rangeMoving && want !== this.main.gear) blockedBy = GearEvent.rangeInterlock
      else if (want === MAIN_L && (this.range.actual === 1 || this.range.shifting)) blockedBy = GearEvent.lowRangeOnly
      else if (want === MAIN_R && Math.abs(s[W + 3]) > REVERSE_OMEGA) blockedBy = GearEvent.reverseMoving
    }
    const delta = want ? Math.abs(this.mainDelta(want)) : 0
    s[MATCH] = i.heading ? this.mainDelta(i.heading) : 0
    const a = this.main.step(h, want, delta, s[T_MAIN], blockedBy !== GearEvent.none)
    if (a === CollarAction.engaged) {
      this.raise(GearEvent.collarIn)
      s[ENGAGED_AT] = delta
    }
    else if (a === CollarAction.released) this.raise(GearEvent.collarOut)
    else if (a === CollarAction.knock) {
      this.raise(GearEvent.knock)
      this.knock(want)
    } else if (a === CollarAction.refused) this.raise(GearEvent.refused)
    else if (a === CollarAction.stuck) this.raise(GearEvent.stuck)
    else if (a === CollarAction.blocked) this.raise(blockedBy)

    // The range: only with the main box in neutral, and air.
    const rd = Math.abs(this.rangeDelta(i.range))
    const r = this.range.step(h, i.range, this.main.out && airOk, rd)
    if (r === CollarAction.engaged) {
      this.raise(GearEvent.rangeShifted)
      s[ENGAGED_AT] = rd
    }
    else if (r === CollarAction.waiting && !airOk && this.main.out) this.raise(GearEvent.airLow)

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

    this.solve(h, i, load)
    s[EVENT] = this.ev
  }

  private raise(e: number) {
    if (rank(e) > rank(this.ev)) this.ev = e
  }

  /** A grinding knock: the teeth's tips bring the two sides' speeds `knock` of the way closer, sharing the impulse by inertia. */
  private knock(gear: number) {
    const s = this.s
    const k = mainRatio(gear)
    this.groups()
    // The input side's inertia (at the input) and the mainshaft side's (at the mainshaft), each with all it is joined to.
    const jIn = this.groupInertia(0) / (this.c[0] * this.c[0])
    const jMain = this.groupInertia(1) / (this.c[1] * this.c[1])
    const rel = s[W + 1] - s[W] / k
    const P = (GEARBOX.dog.knock * rel) / (1 / jMain + 1 / (k * k * jIn))
    this.nudge(1, -P / jMain)
    this.nudge(0, P / (k * jIn))
  }

  /** Works out which shafts move together (engaged collars) and each shaft's speed factor to its group's leader. */
  private groups() {
    const g = this.g, joined = this.joined, c = this.c, lead = this.lead
    g[0] = mainRatio(this.main.gear)
    joined[0] = this.main.engaged ? 1 : 0
    g[1] = RANGE_RATIO[this.range.actual]
    joined[1] = this.range.shifting ? 0 : 1
    g[2] = SPLIT_RATIO[this.split.actual]
    joined[2] = this.split.shifting ? 0 : 1
    // Leaders are the shaft nearest the output in each group; ω_i = c_i · ω_leader.
    for (let b = 3; b >= 0; b--) {
      if (b === 3 || !joined[b]) {
        lead[b] = b
        c[b] = 1
      } else {
        lead[b] = lead[b + 1]
        c[b] = g[b] * c[b + 1]
      }
    }
  }

  private groupInertia(body: number) {
    let sum = 0
    for (let i = 0; i < 4; i++) if (this.lead[i] === this.lead[body]) sum += this.jj[i] * this.c[i] * this.c[i]
    return sum
  }

  /** Changes a shaft's speed by dw and every shaft joined to it in proportion. */
  private nudge(body: number, dw: number) {
    const s = this.s, c = this.c, lead = this.lead
    const dLead = dw / c[body]
    for (let i = 0; i < 4; i++) if (lead[i] === lead[body]) s[W + i] += c[i] * dLead
  }

  /**
   * Adds a cone between shaft a and shaft b (rel = ω_a − r ω_b; torque −t on a, +r t on b) to the implicit system:
   * t = t0 + k (rel_new − rel0), with t0 = cap tanh(rel0 / scale) and k its slope.
   */
  private addCone(h: number, a: number, b: number, r: number, cap: number, j: number) {
    const s = this.s, c = this.c, lead = this.lead, row = this.row, A = this.A, rhs = this.rhs
    const scale = GEARBOX.cone.slipScale
    const rel = s[W + a] - r * s[W + b]
    const th = Math.tanh(rel / scale)
    const t0 = cap * th
    const k = (cap / scale) * (1 - th * th)
    this.coneOn[j] = 1
    this.coneRatio[j] = r
    this.coneT0[j] = t0
    this.coneK[j] = k
    this.coneRel[j] = rel
    const ra = row[lead[a]], rb = row[lead[b]]
    const ca = c[a], cb = r * c[b] // rel_new = ca·w_A − cb·w_B
    const base = t0 - k * rel
    // Row A: + h (−ca) t ;  row B: + h (cb) t, with t = base + k (ca w_A − cb w_B).
    rhs[ra] -= h * ca * base
    A[ra * 4 + ra] += h * k * ca * ca
    A[ra * 4 + rb] -= h * k * ca * cb
    rhs[rb] += h * cb * base
    A[rb * 4 + ra] -= h * k * cb * ca
    A[rb * 4 + rb] += h * k * cb * cb
  }

  private solve(h: number, i: GearboxInputs, load: OutputLoad) {
    const s = this.s, tq = this.tq, st = this.st, jj = this.jj, old = this.old
    for (let b = 0; b < 4; b++) {
      tq[b] = 0
      st[b] = 0
      old[b] = s[W + b]
    }
    tq[0] = i.clutchTorque
    st[0] = i.clutchBrake / Math.max(Math.abs(s[W]), HOLD)
    tq[3] = load.torque
    st[3] = load.stiff
    this.groups()
    this.coneOn.fill(0)
    const c = this.c, lead = this.lead, row = this.row, A = this.A, rhs = this.rhs
    // One unknown per group of joined shafts: its leader's speed.
    let n = 0
    for (let b = 3; b >= 0; b--) if (lead[b] === b) row[b] = n++
    A.fill(0)
    rhs.fill(0)
    for (let b = 3; b >= 0; b--) {
      if (lead[b] !== b) continue
      let Jg = 0, Tg = 0, Sg = 0, Lg = 0
      for (let k = 0; k < 4; k++) {
        if (lead[k] !== b) continue
        Jg += jj[k] * c[k] * c[k]
        Tg += tq[k] * c[k]
        Sg += st[k] * c[k] * c[k]
        Lg += jj[k] * c[k] * s[W + k]
      }
      const r = row[b]
      A[r * 4 + r] = Jg + h * Sg
      rhs[r] = Lg + h * Tg
      // Accelerations from the joined speed (a collar just in shares momentum: that impulse is not a carried torque).
      const w0 = Lg / Jg
      for (let k = 0; k < 4; k++) if (lead[k] === b) old[k] = c[k] * w0
    }
    // The cones of a moving range or splitter, implicit (they are stiff through the range's 3.73): each a friction
    // torque t(rel) between shaft a and shaft b's side at ratio r, linearised about now.
    const cone = GEARBOX.cone
    if (this.range.shifting) this.addCone(h, 1, 2, RANGE_RATIO[this.range.target], cone.range, 0)
    if (this.split.shifting) this.addCone(h, 2, 3, SPLIT_RATIO[this.split.target], cone.split, 1)
    // Solve A w = rhs (symmetric, positive definite, at most 4 × 4) in place.
    for (let p = 0; p < n; p++) {
      const d = A[p * 4 + p]
      for (let q = p + 1; q < n; q++) {
        const f = A[q * 4 + p] / d
        if (f === 0) continue
        for (let k = p; k < n; k++) A[q * 4 + k] -= f * A[p * 4 + k]
        rhs[q] -= f * rhs[p]
      }
    }
    for (let p = n - 1; p >= 0; p--) {
      let v = rhs[p]
      for (let k = p + 1; k < n; k++) v -= A[p * 4 + k] * rhs[k]
      rhs[p] = v / A[p * 4 + p]
    }
    for (let k = 0; k < 4; k++) s[W + k] = c[k] * rhs[row[lead[k]]]
    // The cones' torques at the new speeds, for the joints' accounting.
    for (let j = 0; j < 2; j++) {
      if (!this.coneOn[j]) continue
      const a = j + 1, b = j + 2, r = this.coneRatio[j]
      const t = this.coneT0[j] + this.coneK[j] * (s[W + a] - r * s[W + b] - this.coneRel[j])
      tq[a] -= t
      tq[b] += r * t
    }
    // Torque through each joint, from the input end: what each shaft's torques leave over its own acceleration.
    let acc = 0
    let tMain = 0, tSplit = 0
    for (let b = 0; b < 4; b++) {
      if (b > 0) acc = this.joined[b - 1] ? acc * this.g[b - 1] : 0
      acc += tq[b] - st[b] * s[W + b] - (jj[b] * (s[W + b] - old[b])) / h
      if (b === 0) tMain = acc
      if (b === 2) tSplit = acc
    }
    s[T_MAIN] = this.main.engaged ? tMain : 0
    // The splitter's torque referred to the input through whatever is joined ahead of it.
    const ahead = Math.abs((this.joined[0] ? this.g[0] : 1) * (this.joined[1] ? this.g[1] : 1))
    s[T_SPLIT] = this.split.shifting ? 0 : tSplit / Math.max(ahead, 1e-9)
  }
}

/** Which event wins when two happen in one step: failures over clunks, clunks over nothing. */
function rank(e: number) {
  switch (e) {
    case GearEvent.refused: return 9
    case GearEvent.stuck: return 8
    case GearEvent.knock: return 7
    case GearEvent.reverseMoving:
    case GearEvent.lowRangeOnly:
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
