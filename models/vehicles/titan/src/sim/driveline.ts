/**
 * The Titan's driveline behind the clutch (TRUCK.md 2.5, 3.4): the 18-speed gearbox (gearbox.ts), then a tree of shafts
 * to eight wheels, all solved together in one `ShaftSystem` (solve.ts) each driveline step.
 *
 *   gearbox output ─prop 1─ TRANSFER: centre differential (40 % front, 60 % rear), its lock, the front drive's collar
 *     ├─ front output ─prop 2─ inter-axle diff 1-2 (in axle 2; lock) ─┬─ axle 2's pinion ─ crown ─ axle 2 diff (lock) ─ half-shafts ─ hubs ─ 2L 2R
 *     │                                                               └─ through shaft ─prop 4─ axle 1's pinion ─ crown ─ axle 1 diff (lock) ─ … 1L 1R
 *     └─ rear output ──prop 3─ inter-axle diff 3-4 (in axle 3; lock) ─┬─ axle 3's pinion ─ … 3L 3R
 *                                                                     └─ through shaft ─prop 5─ axle 4's pinion ─ … 4L 4R
 *
 * - **Differentials** are open: each splits its carrier's torque in fixed shares (centre 40:60, the rest 50:50) whatever
 *   its sides' speeds, the carrier turning at their weighted mean.
 * - **Locks** are dogs between a differential's carrier and one side. The lock switch (0 to 3, spec lockPositions) asks
 *   for them; each goes in only once its dog has travelled to the teeth and the speed across it is inside the window (the
 *   driver may have to ease off or roll), and only with air. It comes out only when it carries less than `lockHold`: wind-up
 *   holds it in until the truck rolls back a little or straightens. The lamp is the lock being in, not the switch.
 * - **The front drive's collar** (provisional design, TRUCK.md section 8): a two-sided dog on the centre differential's
 *   front side gear. In 8x8 it joins that gear to the front output; in 8x4 it joins it to the carrier instead, which locks
 *   the centre differential so the rear takes all the torque while the front axles roll free with their wheels. Either
 *   way it carries torque under drive and is held in above `lockHold` (the driver dips the clutch or eases off). On the
 *   way across, a synchroniser cone (spec frontCone) brings the gear to the other side's speed, and the dog goes in only
 *   when they match. Between its sides the centre differential has a free side and drives nothing.
 * - **Propshafts** have torsional give, a stiff spring and damper between their ends (implicit), so locks on grippy ground
 *   in a turn wind them up, and dropping the clutch shunts.
 * - **Hub reductions** and **crown wheels** are gears; their meshes, the differentials and the transfer case's drop gears
 *   lose torque as friction in proportion to what they carried, and every shaft churns oil (losses, provisional).
 * - **Reactions**: each axle housing takes its crown wheel's and hub reductions' torque about the axle (`housingTorque`)
 *   and its pinion's about the truck's long axis (`housingRoll`); the gearbox and transfer case take theirs on the frame
 *   (`engineReaction`). Together they balance the driveline's own spin-up.
 *
 * Bodies are listed from the engine end towards the wheels, so the solver keeps the wheels' and the shafts' between
 * propshafts as its free speeds. State lives in the truck's buffer (contracts.ts). No allocation in a step; deterministic.
 */

import { AXLE_RATIO, DRIVELINE, GEARBOX, TYRE } from '../spec.ts'
import {
  AXLES, HOLD, WHEELS, wheelIndex, type DrivelineOutput, type StateLayout, type StateSlice, type WheelLoads,
} from './contracts.ts'
import { Gearbox, type GearboxInputs } from './gearbox.ts'
import { ShaftSystem } from './solve.ts'
import { RPM } from './table.ts'

/** Crown wheel (29:15) and hub reduction ratios. */
export const CROWN = DRIVELINE.crownTeeth[0] / DRIVELINE.crownTeeth[1]
export const HUB = DRIVELINE.hubReduction

/** The locks, in the order the switch brings them in. */
export const Lock = { centre: 0, interAxleFront: 1, interAxleRear: 2, axle1: 3, axle2: 4, axle3: 5, axle4: 6 } as const
export const LOCKS = 7
export const LOCK_NAMES = ['centre', 'inter-axle 1-2', 'inter-axle 3-4', 'axle 1', 'axle 2', 'axle 3', 'axle 4'] as const

/** Does lock switch position `p` ask for lock `k`? 1: longitudinal (centre, both inter-axle); 2: plus axles 3 and 4's
 *  cross-axle locks; 3: plus axles 1 and 2's, as real 8x8s do. */
export function lockAsked(p: number, k: number) {
  if (k <= Lock.interAxleRear) return p >= 1
  if (k >= Lock.axle3) return p >= 2
  return p >= 3
}

/** The five propshafts. */
export const Prop = { main: 0, front: 1, rear: 2, axle1: 3, axle4: 4 } as const
export const PROPS = 5
export const PROP_NAMES = ['gearbox to transfer case', 'transfer case to axle 2', 'transfer case to axle 3', 'axle 2 to axle 1', 'axle 3 to axle 4'] as const

/** The seven differentials, for their carriers' torque: centre, inter-axle 1-2 and 3-4, axles 1 to 4. */
export const DIFFS = 7

/** Lock and front drive collar phases. */
export const LockPhase = { out: 0, moving: 1, waiting: 2, in: 3 } as const

/** Events, one per step at most (the most important), for messages, lamps and sounds. */
export const DriveEvent = {
  none: 0,
  lockIn: 1,
  lockOut: 2,
  lockWaiting: 3,
  lockHeld: 4,
  frontIn: 5,
  frontOut: 6,
  frontWaiting: 7,
  frontHeld: 8,
  airLow: 9,
} as const

/** Short messages in the car's style, saying what to do. */
export const DRIVE_MESSAGES: Record<number, string> = {
  [DriveEvent.lockWaiting]: 'Lock waiting: ease off so the wheels turn together, or roll a little.',
  [DriveEvent.lockHeld]: 'Lock held in by wind-up: roll back a little or straighten the wheels.',
  [DriveEvent.frontWaiting]: 'Front drive waiting: ease off so the shafts turn together.',
  [DriveEvent.frontHeld]: 'Front drive held under load: ease off the accelerator.',
  [DriveEvent.airLow]: 'Not enough air to work the locks or the front drive.',
}

/** What the driveline is given each step: the gearbox's inputs and the lock and front drive switches. */
export interface DriveInputs extends GearboxInputs {
  /** Lock switch 0 to 3. */
  locks: number
  /** Front drive: 0 out (8x4), 1 in (8x8). */
  frontDrive: number
}

// State slots.
const THETA = 0 // 5 propshaft twists, rad
const PROP_T = 5 // 5 propshaft torques, N·m (last step)
const L_PHASE = 10 // 7 lock phases
const L_TIMER = 17
const L_T = 24 // 7 lock torques, N·m at the dog (last step)
const L_SAID = 31 // 7: the event last reported for each lock (so it is said once per attempt)
const F_POS = 38 // front drive collar: 0 on the 8x4 side, 1 on the 8x8 side
const F_SHIFT = 39
const F_TARGET = 40
const F_TIMER = 41
const F_T = 42
const F_SAID = 43
const CROWN_T = 44 // 4 crown rows' λ (torque on the pinion), N·m
const HUB_T = 48 // 8 hub rows' λ (torque on the half-shaft), N·m
const DIFF_T = 56 // 7 differentials' carrier torque, N·m
const WHEEL_T = 63 // 8 torques the hubs put into the wheels, N·m
const EVENT = 71
const EVENT_LOCK = 72 // which lock the event is about (−1: the front drive or none)
const SIZE = 73

const R = TYRE.rollingRadius
const LOSS_EPS = 1e-12

export class Driveline {
  readonly slice: StateSlice
  readonly sys: ShaftSystem
  readonly gearbox: Gearbox
  /** Bodies of the system, by part. */
  readonly body: {
    transferCarrier: number
    transferFront: number
    transferRear: number
    frontOutput: number
    interAxle: [number, number]
    through: [number, number]
    pinion: number[]
    carrier: number[]
    halfShaft: number[]
    wheel: number[]
  }
  private readonly rowDiff: number[] = []
  private readonly rowCrown: number[] = []
  private readonly rowHub: number[] = []
  private readonly rowLock: number[] = []
  private readonly rowFront8x8: number
  private readonly rowFront8x4: number
  private readonly cone8x8: number
  private readonly cone8x4: number
  private readonly prop: number[] = []
  private readonly propA: number[] = []
  private readonly propB: number[] = []
  /** Bodies spinning about the truck's long axis in each axle housing, and those on the frame (gearbox, transfer case). */
  private readonly rollBodies: number[][]
  private readonly frameBodies: number[]
  private s: Float64Array = new Float64Array(SIZE)
  // Scratch (not state).
  private ev = 0
  private evLock = -1
  private readonly lossRate: Float64Array

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('driveline', SIZE)
    const y = new ShaftSystem('driveline.shafts')
    this.sys = y
    this.gearbox = new Gearbox(layout, y)
    const I = DRIVELINE.inertia, half = DRIVELINE.propInertia / 2
    const gb = this.gearbox.body
    y.setInertia(gb.output, GEARBOX.inertia.output + half)
    const transferCarrier = y.addBody('transfer carrier', I.transferCarrier + half)
    const transferFront = y.addBody('transfer front side', I.transferSide)
    const transferRear = y.addBody('transfer rear side', I.transferSide + half)
    const frontOutput = y.addBody('front output', I.frontOutput + half)
    const ia12 = y.addBody('inter-axle 1-2 carrier', I.interAxleCarrier + half)
    const pinion2 = y.addBody('axle 2 pinion', I.interAxleSide + I.pinion)
    const through12 = y.addBody('through shaft 2-1', I.interAxleSide + half)
    const pinion1 = y.addBody('axle 1 pinion', I.pinion + half)
    const ia34 = y.addBody('inter-axle 3-4 carrier', I.interAxleCarrier + half)
    const pinion3 = y.addBody('axle 3 pinion', I.interAxleSide + I.pinion)
    const through34 = y.addBody('through shaft 3-4', I.interAxleSide + half)
    const pinion4 = y.addBody('axle 4 pinion', I.pinion + half)
    const carrier: number[] = []
    for (let a = 0; a < AXLES; a++) carrier.push(y.addBody(`axle ${a + 1} carrier`, I.axleCarrier))
    const halfShaft: number[] = []
    for (let w = 0; w < WHEELS; w++) halfShaft.push(y.addBody(`half-shaft ${wheelName(w)}`, I.halfShaft))
    const wheel: number[] = []
    for (let w = 0; w < WHEELS; w++) wheel.push(y.addBody(`wheel ${wheelName(w)}`, TYRE.wheelInertia))
    const pinion = [pinion1, pinion2, pinion3, pinion4]
    this.body = {
      transferCarrier, transferFront, transferRear, frontOutput, interAxle: [ia12, ia34], through: [through12, through34],
      pinion, carrier, halfShaft, wheel,
    }

    // Always-on joints first (a later redundant row is the one dropped).
    this.rowDiff.push(y.addDiff('centre differential', transferCarrier, transferFront, transferRear, DRIVELINE.centreFront))
    this.rowDiff.push(y.addDiff('inter-axle 1-2', ia12, pinion2, through12, DRIVELINE.interAxle))
    this.rowDiff.push(y.addDiff('inter-axle 3-4', ia34, pinion3, through34, DRIVELINE.interAxle))
    for (let a = 0; a < AXLES; a++) this.rowCrown.push(y.addGear(`axle ${a + 1} crown`, pinion[a], carrier[a], CROWN))
    for (let a = 0; a < AXLES; a++) {
      this.rowDiff.push(y.addDiff(`axle ${a + 1} differential`, carrier[a], halfShaft[wheelIndex(a, 0)], halfShaft[wheelIndex(a, 1)], 0.5))
    }
    for (let w = 0; w < WHEELS; w++) this.rowHub.push(y.addGear(`hub ${wheelName(w)}`, halfShaft[w], wheel[w], HUB))
    // Switched joints.
    this.rowFront8x8 = y.addRow('front drive (8x8)', transferFront, 1, frontOutput, -1, -1, 0, false)
    this.rowFront8x4 = y.addRow('front drive (8x4)', transferCarrier, 1, transferFront, -1, -1, 0, false)
    this.rowLock.push(y.addRow('centre lock', transferCarrier, 1, transferRear, -1, -1, 0, false))
    this.rowLock.push(y.addRow('inter-axle 1-2 lock', ia12, 1, pinion2, -1, -1, 0, false))
    this.rowLock.push(y.addRow('inter-axle 3-4 lock', ia34, 1, pinion3, -1, -1, 0, false))
    for (let a = 0; a < AXLES; a++) this.rowLock.push(y.addRow(`axle ${a + 1} lock`, carrier[a], 1, halfShaft[wheelIndex(a, 0)], -1, -1, 0, false))
    this.cone8x8 = y.addCoupling('front drive cone (8x8)', transferFront, frontOutput)
    this.cone8x4 = y.addCoupling('front drive cone (8x4)', transferCarrier, transferFront)
    // Propshafts: a drives b.
    const ends: [number, number][] = [[gb.output, transferCarrier], [frontOutput, ia12], [transferRear, ia34], [through12, pinion1], [through34, pinion4]]
    ends.forEach(([a, b], p) => {
      this.propA.push(a)
      this.propB.push(b)
      this.prop.push(y.addCoupling(PROP_NAMES[p], a, b, p === 0 ? DRIVELINE.transferRatio : 1))
    })
    this.rollBodies = [[pinion1], [ia12, pinion2, through12], [ia34, pinion3, through34], [pinion4]]
    this.frameBodies = [gb.input, gb.main, gb.range, gb.output, transferCarrier, transferFront, transferRear, frontOutput]
    y.seal(layout)
    this.lossRate = new Float64Array(y.bodies)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
    this.gearbox.bind(layout, buffer)
    this.sys.bind(layout, buffer)
  }

  /** Every shaft at rest, in neutral, 8x4, no locks, no twist. */
  reset() {
    this.s.fill(0)
    this.gearbox.reset()
    this.sys.omega.fill(0)
    this.s[EVENT_LOCK] = -1
    this.setRows()
    this.sys.invalidate()
  }

  /**
   * Starts rolling at a road speed (km/h) in a gear (0 neutral), every shaft turning with the wheels and nothing twisted;
   * the front drive in or out, every lock out.
   */
  setRolling(gear: number, kmh: number, frontDrive = 0) {
    const s = this.s, w = this.sys.omega, b = this.body
    const wheel = kmh / 3.6 / R
    const prop = wheel * AXLE_RATIO
    s.fill(0)
    s[EVENT_LOCK] = -1
    s[F_POS] = frontDrive ? 1 : 0
    this.gearbox.setGear(gear, prop * DRIVELINE.transferRatio)
    w[b.transferCarrier] = w[b.transferFront] = w[b.transferRear] = w[b.frontOutput] = prop
    for (let t = 0; t < 2; t++) w[b.interAxle[t]] = w[b.through[t]] = prop
    for (let a = 0; a < AXLES; a++) {
      w[b.pinion[a]] = prop
      w[b.carrier[a]] = prop / CROWN
    }
    for (let i = 0; i < WHEELS; i++) {
      w[b.halfShaft[i]] = wheel * HUB
      w[b.wheel[i]] = wheel
    }
    this.setRows()
    this.sys.invalidate()
  }

  // ---- Readouts -----------------------------------------------------------------------------------------------------

  wheelSpeed(i: number) { return this.sys.omega[this.body.wheel[i]] }
  /** Torque the hub reduction puts into wheel i, N·m (positive driving it forwards). */
  wheelTorque(i: number) { return this.s[WHEEL_T + i] }
  /** Torque through propshaft p (Prop), N·m (positive: its front end drives its back end, under drive). */
  propTorque(p: number) { return this.s[PROP_T + p] }
  propTwist(p: number) { return this.s[THETA + p] }
  /** Torque into differential d's carrier (0 centre, 1-2 inter-axle, 3-6 axles 1-4), N·m. */
  diffTorque(d: number) { return this.s[DIFF_T + d] }
  lockPhase(k: number) { return this.s[L_PHASE + k] }
  /** The lamp: lock k is in. */
  lockIn(k: number) { return this.s[L_PHASE + k] === LockPhase.in }
  /** Torque through lock k's dog, N·m (0 when out). */
  lockTorque(k: number) { return this.s[L_T + k] }
  /** Bits of the locks that are in (bit k for Lock k). */
  get lockLamps() {
    let m = 0
    for (let k = 0; k < LOCKS; k++) if (this.lockIn(k)) m |= 1 << k
    return m
  }
  /** The front drive is in (8x8) / out (8x4); false for both while its collar moves. */
  get frontIn() { return !this.s[F_SHIFT] && this.s[F_POS] === 1 }
  get frontOut() { return !this.s[F_SHIFT] && this.s[F_POS] === 0 }
  get frontShifting() { return this.s[F_SHIFT] > 0 }
  get frontTorque() { return this.s[F_T] }
  get event() { return this.s[EVENT] }
  get eventLock() { return this.s[EVENT_LOCK] }
  /** Road speed from the wheels' mean, km/h. */
  get speedKmh() {
    let sum = 0
    for (let i = 0; i < WHEELS; i++) sum += this.wheelSpeed(i)
    return (sum / WHEELS) * R * 3.6
  }
  /** A lock is in above the warning speed (locks are not dropped by speed, provisional). */
  get lockWarning() { return this.lockLamps !== 0 && Math.abs(this.speedKmh) > DRIVELINE.lockWarnKmh }
  /** Speed across lock k's dog, rpm (signed: carrier side faster). */
  lockDelta(k: number) {
    const w = this.sys.omega, b = this.body
    if (k === Lock.centre) return (w[b.transferCarrier] - w[b.transferRear]) * RPM
    if (k === Lock.interAxleFront) return (w[b.interAxle[0]] - w[b.pinion[1]]) * RPM
    if (k === Lock.interAxleRear) return (w[b.interAxle[1]] - w[b.pinion[2]]) * RPM
    const a = k - Lock.axle1
    return (w[b.carrier[a]] - w[b.halfShaft[wheelIndex(a, 0)]]) * RPM
  }
  /** Speed across the front drive collar's teeth on one side (1: 8x8, 0: 8x4), rpm. */
  frontDelta(side: number) {
    const w = this.sys.omega, b = this.body
    return (side ? w[b.transferFront] - w[b.frontOutput] : w[b.transferCarrier] - w[b.transferFront]) * RPM
  }

  // ---- The step -----------------------------------------------------------------------------------------------------

  /** One driveline step of h (DRIVELINE_STEP) with the outside loads on the wheels; writes `out` for the chassis. */
  step(h: number, i: DriveInputs, loads: WheelLoads, out: DrivelineOutput) {
    const y = this.sys, s = this.s
    y.clearLoads()
    this.ev = DriveEvent.none
    this.evLock = -1
    this.gearbox.prepare(h, i)
    this.collars(h, i)
    const wheel = this.body.wheel
    for (let w = 0; w < WHEELS; w++) {
      y.torque[wheel[w]] += loads.torque[w]
      y.stiff[wheel[w]] += loads.stiff[w]
    }
    this.losses()
    const k = DRIVELINE.propStiffness, c = DRIVELINE.propDamping
    for (let p = 0; p < PROPS; p++) y.setCoupling(this.prop[p], y.cR[this.prop[p]], k * s[THETA + p], h * k + c)
    y.solve(h)
    const om = y.omega
    for (let p = 0; p < PROPS; p++) s[THETA + p] += h * (om[this.propA[p]] - y.cR[this.prop[p]] * om[this.propB[p]])
    this.gearbox.finish()
    this.record(h, i, out)
  }

  /** The locks' and front drive collar's moves, and the rows they make for this step. */
  private collars(h: number, i: DriveInputs) {
    const s = this.s
    // A fork needs lockMinBar to start moving; once moving or in, its cylinder holds on a little less (the air it takes
    // as it starts must not drop it back out: phase 4).
    const air = i.air >= DRIVELINE.lockMinBar
    const airHeld = i.air >= DRIVELINE.lockMinBar - DRIVELINE.lockAirHysteresis
    const travel = DRIVELINE.lockTravel, hold = DRIVELINE.lockHold, win = DRIVELINE.lockWindowRpm

    // The front drive's collar.
    const want = i.frontDrive >= 0.5 ? 1 : 0
    if (!s[F_SHIFT]) {
      if (want === s[F_POS]) s[F_SAID] = 0
      else if (!air) this.once(F_SAID, DriveEvent.airLow, -1)
      else if (Math.abs(s[F_T]) > hold) this.once(F_SAID, DriveEvent.frontHeld, -1)
      else {
        s[F_SHIFT] = 1
        s[F_TIMER] = 0
        s[F_SAID] = 0
        this.raise(DriveEvent.frontOut, -1)
      }
    }
    if (s[F_SHIFT]) {
      s[F_TARGET] = want
      s[F_TIMER] += h
      if (airHeld) {
        const b = this.body
        if (want) this.cone(this.cone8x8, b.transferFront, b.frontOutput)
        else this.cone(this.cone8x4, b.transferCarrier, b.transferFront)
      }
      if (s[F_TIMER] >= travel) {
        if (airHeld && Math.abs(this.frontDelta(want)) < win) {
          s[F_POS] = want
          s[F_SHIFT] = 0
          s[F_SAID] = 0
          this.raise(DriveEvent.frontIn, -1)
        } else this.once(F_SAID, airHeld ? DriveEvent.frontWaiting : DriveEvent.airLow, -1)
      }
    }

    // The locks.
    const position = Math.round(i.locks)
    for (let k = 0; k < LOCKS; k++) {
      const asked = lockAsked(position, k)
      const ph = s[L_PHASE + k]
      const pushed = asked && (ph === LockPhase.out ? air : airHeld)
      if (ph === LockPhase.in) {
        if (pushed) s[L_SAID + k] = 0
        else if (Math.abs(s[L_T + k]) > hold) this.once(L_SAID + k, DriveEvent.lockHeld, k)
        else {
          s[L_PHASE + k] = LockPhase.out
          s[L_TIMER + k] = 0
          s[L_SAID + k] = 0
          this.raise(DriveEvent.lockOut, k)
        }
        continue
      }
      if (!pushed) {
        s[L_PHASE + k] = LockPhase.out
        s[L_TIMER + k] = 0
        if (asked) this.once(L_SAID + k, DriveEvent.airLow, k)
        else s[L_SAID + k] = 0
        continue
      }
      if (ph === LockPhase.out) {
        s[L_PHASE + k] = LockPhase.moving
        s[L_TIMER + k] = 0
      }
      if (s[L_PHASE + k] === LockPhase.moving) {
        s[L_TIMER + k] += h
        if (s[L_TIMER + k] >= travel) s[L_PHASE + k] = LockPhase.waiting
      }
      if (s[L_PHASE + k] === LockPhase.waiting) {
        if (Math.abs(this.lockDelta(k)) < win) {
          s[L_PHASE + k] = LockPhase.in
          s[L_SAID + k] = 0
          this.raise(DriveEvent.lockIn, k)
        } else this.once(L_SAID + k, DriveEvent.lockWaiting, k)
      }
    }
    this.setRows()
  }

  /** A synchroniser cone between a and b, implicit: a friction torque that builds over the slip scale. */
  private cone(coupling: number, a: number, b: number) {
    const w = this.sys.omega
    const { capacity, slipScale } = DRIVELINE.frontCone
    const rel = w[a] - w[b]
    const th = Math.tanh(rel / slipScale)
    const k = (capacity / slipScale) * (1 - th * th)
    this.sys.setCoupling(coupling, 1, capacity * th - k * rel, k)
  }

  private setRows() {
    const s = this.s, y = this.sys
    const engaged8x4 = !s[F_SHIFT] && s[F_POS] === 0
    y.setActive(this.rowFront8x8, !s[F_SHIFT] && s[F_POS] === 1)
    y.setActive(this.rowFront8x4, engaged8x4)
    for (let k = 0; k < LOCKS; k++) {
      // In 8x4 the collar already locks the centre differential: its own lock would only repeat that.
      y.setActive(this.rowLock[k], s[L_PHASE + k] === LockPhase.in && !(k === Lock.centre && engaged8x4))
    }
  }

  /**
   * Losses as friction against each part's turning, in proportion to what it carried last step (transfer case meshes and
   * the centre differential, the inter-axle differentials, each crown mesh, axle differential and hub reduction), and oil
   * churning on every shaft behind the gearbox.
   */
  private losses() {
    const s = this.s, y = this.sys, b = this.body, lr = this.lossRate
    const mesh = GEARBOX.meshLoss, m = DRIVELINE.meshes, diff = DRIVELINE.diffLoss
    lr.fill(0)
    this.friction(b.transferCarrier, (m.transfer * mesh + diff) * Math.abs(s[PROP_T + Prop.main]))
    this.friction(b.interAxle[0], diff * Math.abs(s[PROP_T + Prop.front]))
    this.friction(b.interAxle[1], diff * Math.abs(s[PROP_T + Prop.rear]))
    for (let a = 0; a < AXLES; a++) {
      this.friction(b.pinion[a], m.crown * mesh * Math.abs(s[CROWN_T + a]))
      this.friction(b.carrier[a], diff * CROWN * Math.abs(s[CROWN_T + a]))
    }
    for (let w = 0; w < WHEELS; w++) this.friction(b.halfShaft[w], m.hub * mesh * Math.abs(s[HUB_T + w]))
    const ch = DRIVELINE.churning
    for (let i = b.transferCarrier; i < b.wheel[0]; i++) {
      y.torque[i] -= ch * y.omega[i]
      y.stiff[i] += ch
      lr[i] += ch
    }
  }

  private friction(body: number, capacity: number) {
    if (capacity <= LOSS_EPS) return
    const y = this.sys
    const w = y.omega[body]
    const rate = capacity / Math.max(Math.abs(w), HOLD)
    y.torque[body] -= rate * w
    y.stiff[body] += rate
    this.lossRate[body] += rate
  }

  /** After the solve: what each joint carried (state, for the next step's rules and losses), readouts and reactions. */
  private record(h: number, i: DriveInputs, out: DrivelineOutput) {
    const s = this.s, y = this.sys, b = this.body, om = y.omega, lam = y.lambda
    for (let p = 0; p < PROPS; p++) s[PROP_T + p] = y.couplingTorque[this.prop[p]]
    for (let k = 0; k < LOCKS; k++) s[L_T + k] = y.isActive(this.rowLock[k]) ? lam[this.rowLock[k]] : 0
    s[F_T] = y.isActive(this.rowFront8x8) ? lam[this.rowFront8x8] : y.isActive(this.rowFront8x4) ? lam[this.rowFront8x4] : 0
    for (let d = 0; d < DIFFS; d++) s[DIFF_T + d] = -lam[this.rowDiff[d]]
    for (let a = 0; a < AXLES; a++) s[CROWN_T + a] = lam[this.rowCrown[a]]
    for (let w = 0; w < WHEELS; w++) {
      s[HUB_T + w] = lam[this.rowHub[w]]
      s[WHEEL_T + w] = -HUB * lam[this.rowHub[w]]
      out.wheelSpeed[w] = om[b.wheel[w]]
    }
    // About the axle: the crown mesh's reaction (r·λ) and each hub's ring gear ((hub − 1)·λ), and the losses' friction.
    for (let a = 0; a < AXLES; a++) {
      const l = wheelIndex(a, 0), r = wheelIndex(a, 1)
      let t = CROWN * lam[this.rowCrown[a]] + (HUB - 1) * (lam[this.rowHub[l]] + lam[this.rowHub[r]])
      t += this.lossRate[b.carrier[a]] * om[b.carrier[a]] + this.lossRate[b.halfShaft[l]] * om[b.halfShaft[l]] + this.lossRate[b.halfShaft[r]] * om[b.halfShaft[r]]
      out.housingTorque[a] = t
    }
    // About the long axis (+Z; shafts turn about −Z): each housing takes its Z-spinning parts' spin-up less the props'
    // torque into them; the frame the same for the gearbox and transfer case, less the clutch's torque into the input.
    const front = s[PROP_T + Prop.front], rear = s[PROP_T + Prop.rear], ax1 = s[PROP_T + Prop.axle1], ax4 = s[PROP_T + Prop.axle4]
    out.housingRoll[0] = this.spin(this.rollBodies[0], h) - ax1
    out.housingRoll[1] = this.spin(this.rollBodies[1], h) - (front - ax1)
    out.housingRoll[2] = this.spin(this.rollBodies[2], h) - (rear - ax4)
    out.housingRoll[3] = this.spin(this.rollBodies[3], h) - ax4
    out.engineReaction = this.spin(this.frameBodies, h) + front + rear - i.clutchTorque
    s[EVENT] = this.ev
    s[EVENT_LOCK] = this.evLock
  }

  /** Σ J·α of some bodies over the last step, N·m. */
  private spin(list: readonly number[], h: number) {
    const y = this.sys, om = y.omega, w0 = y.omegaStart, J = y.J
    let sum = 0
    for (let k = 0; k < list.length; k++) {
      const n = list[k]
      sum += (J[n] * (om[n] - w0[n])) / h
    }
    return sum
  }

  private once(slot: number, e: number, lock: number) {
    if (this.s[slot] === e) return
    this.s[slot] = e
    this.raise(e, lock)
  }

  private raise(e: number, lock: number) {
    if (rank(e) > rank(this.ev)) {
      this.ev = e
      this.evLock = lock
    }
  }
}

function rank(e: number) {
  switch (e) {
    case DriveEvent.lockHeld:
    case DriveEvent.frontHeld: return 6
    case DriveEvent.airLow: return 5
    case DriveEvent.lockWaiting:
    case DriveEvent.frontWaiting: return 4
    case DriveEvent.lockIn:
    case DriveEvent.frontIn: return 3
    case DriveEvent.lockOut:
    case DriveEvent.frontOut: return 2
    default: return 0
  }
}

/** "1L", "1R", … "4R". */
export function wheelName(i: number) {
  return `${(i >> 1) + 1}${i & 1 ? 'R' : 'L'}`
}
