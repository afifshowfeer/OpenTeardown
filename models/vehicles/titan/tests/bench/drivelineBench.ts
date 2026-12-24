/**
 * Phase 3's bench scenarios: the whole driveline on the eight-wheel ground (lib/driverig.ts). Each returns its record
 * and the figures the tests check (tests/driveline.test.ts) and run.ts plots (`npm run bench -w @openteardown/titan --
 * driveline`).
 *
 * Every scenario drives only through the controls: pedals, lever, the lock switch and the front drive switch.
 */

import { G, MASS } from '../../src/spec.ts'
import { WHEELS } from '../../src/sim/contracts.ts'
import { LOCKS, PROPS, Prop, wheelName } from '../../src/sim/driveline.ts'
import { DriveRig } from './lib/driverig.ts'
import { staticLoads, type GroundSetup } from './lib/eightWheels.ts'
import { Recorder } from './lib/record.ts'

export const WHEEL_COLUMNS = Array.from({ length: WHEELS }, (_, i) => `T${wheelName(i)}`)
export const SPEED_COLUMNS = Array.from({ length: WHEELS }, (_, i) => `w${wheelName(i)}`)
const PROP_COLUMNS = Array.from({ length: PROPS }, (_, p) => `prop${p + 1}`)
export const COLUMNS = ['t', 'kmh', 'x', 'rpm', 'gear', 'lamps', 'front', ...WHEEL_COLUMNS, ...SPEED_COLUMNS, ...PROP_COLUMNS]

/** Grip for one side on ice (0.1) and the other on asphalt. */
export const LEFT_ON_ICE = [0.1, 1, 0.1, 1, 0.1, 1, 0.1, 1]

function record(rig: DriveRig, rec: Recorder) {
  const L = rig.driveline
  const row: number[] = [rig.time, rig.speedKmh, rig.ground.distance, rig.rpm, rig.gearbox.gear, L.lockLamps, L.frontIn ? 1 : L.frontOut ? 0 : 0.5]
  for (let i = 0; i < WHEELS; i++) row.push(L.wheelTorque(i))
  for (let i = 0; i < WHEELS; i++) row.push(L.wheelSpeed(i))
  for (let p = 0; p < PROPS; p++) row.push(L.propTorque(p))
  rec.push(...row)
}

/** Runs the rig for `seconds`, recording every `every` s, calling `each` before every step. */
export function drive(rig: DriveRig, rec: Recorder, seconds: number, each?: (rig: DriveRig) => void, every = 0.05) {
  const end = rig.time + seconds - 1e-9
  let next = rig.time
  while (rig.time < end) {
    each?.(rig)
    rig.step()
    if (rig.time >= next - 1e-9) {
      record(rig, rec)
      next += every
    }
  }
}

export interface PullOptions {
  /** Lock switch position, 0 to 3, set at a standstill before the clutch comes up. */
  locks?: number
  frontDrive?: number
  /** Gear (1: L low), accelerator, and how long to drive after the clutch is up, s. */
  gear?: number
  throttle?: number
  seconds?: number
  /** How long the clutch takes to come up, s. */
  clutchTime?: number
}

/**
 * A pull-away from rest: lock switch and front drive set, clutch held down in gear, then the accelerator and the clutch
 * brought up over `clutchTime`, then held for `seconds`.
 */
export function pull(setup: GroundSetup, o: PullOptions = {}) {
  const rig = new DriveRig(setup)
  const rec = new Recorder(COLUMNS)
  const c = rig.controls
  rig.start(o.gear ?? 1, 0, o.frontDrive ?? 1)
  c.locks = o.locks ?? 0
  drive(rig, rec, 0.4)
  const lampsAtRest = rig.driveline.lockLamps
  c.throttle = o.throttle ?? 0.6
  const ct = o.clutchTime ?? 2
  const t0 = rig.time
  drive(rig, rec, ct, (r) => { r.controls.clutch = Math.max(0, 1 - (r.time - t0) / ct) })
  drive(rig, rec, o.seconds ?? 8)
  return { rig, rec, lampsAtRest }
}

/** Mean of a column over the record's last `seconds`. */
export function tailMean(rec: Recorder, name: string, seconds: number) {
  const t = rec.column('t'), v = rec.column(name)
  const from = t[t.length - 1] - seconds
  let s = 0, n = 0
  for (let i = 0; i < t.length; i++) if (t[i] >= from) { s += v[i]; n++ }
  return s / n
}

/** Each wheel's share of the summed wheel torque over the last `seconds`. */
export function shares(rec: Recorder, seconds: number) {
  const m = WHEEL_COLUMNS.map((c) => tailMean(rec, c, seconds))
  const sum = m.reduce((a, b) => a + b, 0)
  return m.map((x) => x / sum)
}

/** A driver's stop: the brakes applied over 0.3 s to 25,000 N·m in all (about 3 m/s² empty on the flat). */
export const STOP_BRAKE = 25000
const braking = (t0: number) => (r: DriveRig) => { r.controls.brake = STOP_BRAKE * Math.min(1, (r.time - t0) / 0.3) }

// ---- The scenarios ---------------------------------------------------------------------------------------------------

/**
 * Torque split on rollers: each wheel on its own roller with a viscous load, the front rollers loaded three times as
 * hard as the rear. Open, the differentials still split 40:60 and 50:50 (the lightly loaded rear rollers simply turn
 * faster); with every lock in all turn together and the split follows the load.
 */
export function rollers(locks: number) {
  const rig = new DriveRig({ kind: 'rollers', rollerMass: MASS.total / 8 })
  rig.ground.rollerLoads = ROLLER_LOADS
  const rec = new Recorder(COLUMNS)
  const c = rig.controls
  rig.start(3, 0, 1)
  c.locks = locks
  drive(rig, rec, 0.4)
  c.throttle = 0.5
  const t0 = rig.time
  drive(rig, rec, 1.5, (r) => { r.controls.clutch = Math.max(0, 1 - (r.time - t0) / 1.5) })
  drive(rig, rec, 6)
  return { rig, rec }
}

/** The rollers' loads, N per m/s: the front four three times the rear's. */
export const ROLLER_LOADS = [3, 3, 3, 3, 1, 1, 1, 1].map((k) => k * 4000)

/** A pull-away on 10 % with one side on ice, at a lock position: does it climb? */
export function splitSlope(locks: number, seconds = 10) {
  return pull({ kind: 'truck', grade: 0.1, grip: LEFT_ON_ICE }, { locks, throttle: 0.7, seconds })
}

/** A pull-away on 10 % with both of axle 2's wheels on ice. */
export function axleOnIce(locks: number, seconds = 10) {
  const grip = [1, 1, 0.1, 0.1, 1, 1, 1, 1]
  return pull({ kind: 'truck', grade: 0.1, grip }, { locks, throttle: 0.7, seconds })
}

/** A pull-away on the flat with wheel 1L lifted clear of the ground. */
export function lifted(locks: number, seconds = 6) {
  return pull({ kind: 'truck', lifted: [0] }, { locks, throttle: 0.4, seconds })
}

/**
 * Wind-up: round a 10 m circle (at the bogie's middle) at a crawl in L with the hand throttle, the given locks in; then
 * stopped on the brakes with the clutch down, the brakes let off (the twist stays: the tyres hold it), the lock switch
 * turned to 0 (the locks are held in); then the truck rolled back a metre or two by a small push, which lets it go.
 */
export function windUp(locks = 1, push = -6000) {
  const rig = new DriveRig({ kind: 'truck', radius: 10 })
  const rec = new Recorder(COLUMNS)
  const c = rig.controls
  const marks: Record<string, number> = {}
  rig.start(1, 0, 1)
  c.locks = locks
  const go = (s: number, each?: (r: DriveRig) => void) => drive(rig, rec, s, each)
  go(0.4)
  c.handThrottle = 900
  const t0 = rig.time
  go(2, (r) => { r.controls.clutch = Math.max(0, 1 - (r.time - t0) / 2) })
  go(14)
  marks.built = rig.time
  // Stop: clutch down, brakes on, hand throttle off.
  c.handThrottle = 0
  c.clutch = 1
  go(2, braking(rig.time))
  c.brake = 0
  go(2)
  marks.held = rig.time
  c.locks = 0
  go(1)
  marks.switchedOff = rig.time
  // Roll back: a small push towards the rear (as a slope or a shove would give).
  rig.ground.push = push
  go(4)
  rig.ground.push = 0
  go(1)
  marks.end = rig.time
  return { rig, rec, marks }
}

/** Every lock in, round a 10 m circle at a crawl for `seconds`: it must stay steady. */
export function allLocksCircle(seconds = 60) {
  const rig = new DriveRig({ kind: 'truck', radius: 10 })
  const rec = new Recorder(COLUMNS)
  const c = rig.controls
  rig.start(1, 0, 1)
  c.locks = 3
  drive(rig, rec, 0.4)
  c.handThrottle = 1000
  const t0 = rig.time
  drive(rig, rec, 2, (r) => { r.controls.clutch = Math.max(0, 1 - (r.time - t0) / 2) })
  drive(rig, rec, seconds)
  return { rig, rec }
}

/**
 * Lock engagement waits for matching speeds: left wheels on ice, pulling away hard with no locks (the ice wheels spin);
 * the switch turned to 3 while they spin (the locks across them wait); stopped on the brakes with the clutch down (the
 * wheels' speeds meet and the locks go in); then away again, climbing on the locks.
 */
export function lockWaits() {
  const rig = new DriveRig({ kind: 'truck', grade: 0.1, grip: LEFT_ON_ICE })
  const rec = new Recorder(COLUMNS)
  const c = rig.controls
  const marks: Record<string, number> = {}
  rig.start(1, 0, 1)
  drive(rig, rec, 0.4)
  c.throttle = 0.7
  const t0 = rig.time
  drive(rig, rec, 1.5, (r) => { r.controls.clutch = Math.max(0, 1 - (r.time - t0) / 1.5) })
  drive(rig, rec, 1.5)
  marks.asked = rig.time
  c.locks = 3
  c.parkBrake = 0
  drive(rig, rec, 2)
  marks.lifted = rig.time
  const lampsSpinning = rig.driveline.lockLamps
  c.throttle = 0
  c.clutch = 1
  let inAt = NaN
  const brake = braking(rig.time)
  drive(rig, rec, 3, (r) => {
    brake(r)
    if (Number.isNaN(inAt) && r.driveline.lockLamps === 0b1111111) inAt = r.time
  })
  c.brake = 0
  c.throttle = 0.7
  const t1 = rig.time
  drive(rig, rec, 1.5, (r) => { r.controls.clutch = Math.max(0, 1 - (r.time - t1) / 1.5) })
  drive(rig, rec, 6)
  return { rig, rec, marks, lampsSpinning, inAt }
}

/**
 * The front drive switch, on a 10 % hill in L at a third throttle (more spins the light rear wheels in 8x4). In 8x4 the
 * collar ties the centre differential's front side gear to its carrier, so it carries the front side's 40 % back into
 * the carrier; in 8x8 it carries the front axles' share. Either way it is held while the truck pulls. Pulling away in 8x4
 * (the front axles roll free); the switch put to 8x8 under load (held); stopped on the brakes with the clutch down until
 * the lamp shows (the collar comes out, its cone brings the side gear to the front output's speed, it goes in); a hill
 * start (the front takes 40 %); then back to 8x4 the same way. Each request waits 5 s after the clutch is up, for the
 * take-up's shuffle to settle (at a crawl only the tyres damp it, and its troughs would let the collar out). The times
 * are when the collar started to move and when it was home.
 */
export function frontDrive() {
  const rig = new DriveRig({ kind: 'truck', grade: 0.1 })
  const rec = new Recorder(COLUMNS)
  const c = rig.controls
  const marks: Record<string, number> = {}
  const times = { leftFor8x8: NaN, in8x8: NaN, leftFor8x4: NaN, in8x4: NaN }
  const watch = (r: DriveRig) => {
    const L = r.driveline
    if (c.frontDrive === 1) {
      if (Number.isNaN(times.leftFor8x8) && L.frontShifting) times.leftFor8x8 = r.time
      if (Number.isNaN(times.in8x8) && L.frontIn) times.in8x8 = r.time
    } else if (marks.back !== undefined) {
      if (Number.isNaN(times.leftFor8x4) && L.frontShifting) times.leftFor8x4 = r.time
      if (Number.isNaN(times.in8x4) && L.frontOut) times.in8x4 = r.time
    }
  }
  // A hill start: the brakes let off as the clutch comes up.
  const away = () => {
    c.throttle = 0.3
    const t0 = rig.time
    drive(rig, rec, 1.5, (r) => {
      watch(r)
      const u = Math.min(1, (r.time - t0) / 1.5)
      r.controls.clutch = 1 - u
      r.controls.brake = u < 0.5 ? STOP_BRAKE * (1 - 2 * u) : 0
    })
  }
  // Stopped on the brakes, clutch down, until the collar is home (the lamp), at most 3 s.
  const stop = () => {
    c.throttle = 0
    c.clutch = 1
    const end = rig.time + 3
    const brake = braking(rig.time)
    drive(rig, rec, 0.5, (r) => { brake(r); watch(r) })
    const home = () => (c.frontDrive === 1 ? rig.driveline.frontIn : rig.driveline.frontOut)
    while (!home() && rig.time < end) drive(rig, rec, 0.02, watch)
  }
  rig.start(1, 0, 0)
  drive(rig, rec, 0.3)
  away()
  drive(rig, rec, 5)
  marks.asked = rig.time
  c.frontDrive = 1
  drive(rig, rec, 1.5, watch)
  marks.stopped = rig.time
  stop()
  away()
  drive(rig, rec, 5, watch)
  marks.back = rig.time
  c.frontDrive = 0
  drive(rig, rec, 1.5, watch)
  marks.stoppedBack = rig.time
  stop()
  away()
  drive(rig, rec, 4, watch)
  return { rig, rec, marks, times }
}

export { G, LOCKS, Prop, staticLoads }
