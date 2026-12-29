/**
 * Phase 7's bench: the whole truck (src/sim/truck.ts) against the rows of TRUCK.md section 4 that need it all together, headless
 * on flat ground, slopes and split surfaces: the crawl, the run-up and top speed, the hill starts and the spring brakes, the
 * stop from 80 km/h, the engine brake on the road, the locks on a split slope and in a tight circle, the same drive twice,
 * and the cost of a step. Each returns its figures and a Recorder for the plots (run.ts `truck`).
 */

import { flatGround, type Ground } from '@openteardown/drive/world/ground.ts'
import { BODY_STEP, CONTROL_KEYS, newExternalLoad, packControls, unpackControls } from '../../src/sim/contracts.ts'
import { Assist, pedalFor } from '../../src/sim/assists.ts'
import { Circuit } from '../../src/sim/air.ts'
import { Prop } from '../../src/sim/driveline.ts'
import { slotTarget, selection } from '../../src/sim/shifter.ts'
import { Truck } from '../../src/sim/truck.ts'
import { makeLine, Pilot } from './lib/pilot.ts'
import { Recorder } from './lib/record.ts'
import { DOWNHILL, UPHILL, slopeGround } from './lib/truckGround.ts'

const FLAT = flatGround(0)

/** Puts the hand on a gear's slot (or the neutral rail), with its range and split. */
export function select(t: Truck, gear: number, force = 1) {
  const c = t.controls
  const sel = selection(gear)
  const slot = slotTarget(sel.main)
  c.leverX = slot.x; c.leverY = slot.y; c.leverForce = force
  c.range = sel.range; c.split = sel.split
}

// ---------------------------------------------------------------------------------------------------------------------
// Crawl: gear 1 (L low lo) on the flat at idle, no accelerator, Real
// ---------------------------------------------------------------------------------------------------------------------

export function crawl(seconds = 40) {
  const t = new Truck()
  t.reset(FLAT, 0, 0, UPHILL, { gear: 1, assist: Assist.ultra })
  const c = t.controls
  c.parkBrake = 0
  // The driver lets the clutch up over 3 s, no accelerator.
  const rec = new Recorder(['t', 'kmh', 'rpm', 'clutch'])
  let n = 0
  const speeds: number[] = []
  t.run(FLAT, seconds, () => {
    c.clutch = Math.max(0, 1 - t.time / 3)
    if (t.time > seconds - 15) speeds.push(t.speedKmh)
    if (n++ % 50 === 0) rec.push(t.time, t.speedKmh, t.rpm, c.clutch)
  })
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length
  return { mean, min: Math.min(...speeds), max: Math.max(...speeds), rpm: t.rpm, stalled: !t.engine.running, rec }
}

// ---------------------------------------------------------------------------------------------------------------------
// Run-up: empty, 8x4, dry asphalt, full accelerator, good shifts; then the limiter
// ---------------------------------------------------------------------------------------------------------------------

export function runUp(level: number = Assist.helped, seconds = 80) {
  const t = new Truck()
  t.reset(FLAT, 0, 0, UPHILL, { assist: level })
  const line = makeLine([[0, -10], [0, 4000]])
  const pilot = new Pilot(t, line, { kmh: 200, startGear: level === Assist.helped ? 3 : 0 })
  const rec = new Recorder(['t', 'kmh', 'rpm', 'gear', 'throttle', 'clutch', 'x'])
  let t60 = NaN, t40 = NaN, n = 0
  const shifts: number[] = []
  let last = 0
  for (let k = 0; k < seconds / BODY_STEP; k++) {
    pilot.drive(BODY_STEP)
    t.controls.throttle = t.time > 0.5 ? 1 : 0
    t.step(FLAT)
    const kmh = t.speedKmh
    if (Number.isNaN(t40) && kmh >= 40) t40 = t.time - 0.5
    if (Number.isNaN(t60) && kmh >= 60) t60 = t.time - 0.5
    const g = t.gearbox.gear
    if (g !== 0 && g !== last) { shifts.push(g); last = g }
    if (n++ % 50 === 0) rec.push(t.time, kmh, t.rpm, g, t.drive.throttle, t.drive.clutch, t.chassis.pos[0])
  }
  // The limiter: the last 20 s.
  const ts = rec.column('t'), ks = rec.column('kmh')
  const tail = ks.filter((_, i) => ts[i] > seconds - 20)
  return { t40, t60, top: Math.max(...tail), topMin: Math.min(...tail), shifts, grinds: 0, rec, truck: t }
}

// ---------------------------------------------------------------------------------------------------------------------
// Hill starts and the spring brakes
// ---------------------------------------------------------------------------------------------------------------------

/**
 * From rest on `grade` facing uphill, Helped, in L (gear 1), the front drive in or out, every lock out: a driver's hill start.
 * Held on the foot brake and the spring brakes (the spring brakes alone hold only the bogie: not enough on 40 % empty), the
 * lever in L; then the accelerator to the floor, the hand valve let go, and the foot brake let go as the clutch bites (once it
 * clamps a quarter). Returns how far it climbed in `seconds`, the most it rolled back, and whether the engine stalled.
 */
export function hillStart(grade: number, ballast = 0, frontDrive = 1, seconds = 30, locks = 0) {
  const g = slopeGround(grade)
  const t = new Truck({ ballast })
  t.reset(g, 0, 0, UPHILL, { assist: Assist.helped, frontDrive, parked: true })
  const c = t.controls
  c.locks = locks
  c.frontDrive = frontDrive
  c.brake = 1
  select(t, 1)
  t.run(g, 2)
  c.leverForce = 0
  const y0 = t.chassis.pos[1]
  let back = 0, n = 0, bite = false
  const rec = new Recorder(['t', 'y', 'kmh', 'rpm', 'clutch', 'brake'])
  t.run(g, seconds, () => {
    c.throttle = 1
    c.parkBrake = 0
    if (!bite && t.drive.clutch <= pedalFor(0.25)) bite = true
    if (bite) c.brake = Math.max(0, c.brake - BODY_STEP / 0.3)
    back = Math.max(back, y0 - t.chassis.pos[1])
    if (n++ % 50 === 0) rec.push(t.time, t.chassis.pos[1] - y0, t.speedKmh, t.rpm, t.drive.clutch, c.brake)
  })
  return { climbed: t.chassis.pos[1] - y0, back, kmh: t.speedKmh, stalled: !t.engine.running, clutchC: t.clutch.temperature, rec }
}

/** Parked (spring brakes on, engine idling in neutral) on `grade` facing up or down: how far it creeps in `seconds`, m. */
export function springHold(grade: number, facingUp: boolean, ballast = 0, seconds = 10) {
  const g = slopeGround(grade)
  const t = new Truck({ ballast })
  t.reset(g, 0, 0, facingUp ? UPHILL : DOWNHILL, { assist: Assist.ultra, parked: true })
  t.controls.parkBrake = 1
  t.run(g, 1)
  const p0 = [t.chassis.pos[0], t.chassis.pos[1]]
  t.run(g, seconds)
  return Math.hypot(t.chassis.pos[0] - p0[0], t.chassis.pos[1] - p0[1])
}

// ---------------------------------------------------------------------------------------------------------------------
// Stop from 80 km/h: empty, dry asphalt, ABS, Helped (the clutch goes down as the revs fall)
// ---------------------------------------------------------------------------------------------------------------------

export function stop(kmh = 80, ballast = 0, abs = true) {
  const t = new Truck({ ballast })
  t.reset(FLAT, 0, 0, UPHILL, { gear: 16, kmh, assist: Assist.helped, parked: false })
  const c = t.controls
  c.parkBrake = 0
  c.clutch = 0
  select(t, 16, 0)
  t.brakes.absEnabled = abs
  t.run(FLAT, 0.2)
  const x0 = t.chassis.pos[0], y0 = t.chassis.pos[1], t0 = t.time
  c.brake = 1
  c.throttle = 0
  const rec = new Recorder(['t', 'kmh', 'front', 'rear', 'chamber1', 'chamber4', 'abs', 'x'])
  let n = 0, chamberFull = NaN, off = 0
  while (t.speed > 0.05 && t.time - t0 < 20) {
    t.step(FLAT)
    off = Math.max(off, Math.abs(t.chassis.pos[0] - x0))
    if (Number.isNaN(chamberFull) && t.brakes.chamber(0) >= 0.9 * t.brakes.demand(Circuit.serviceFront)) chamberFull = t.time - t0
    if (n++ % 10 === 0) rec.push(t.time - t0, t.speedKmh, t.air.frontService, t.air.rearService, t.brakes.chamber(0), t.brakes.chamber(6), t.brakes.absActive ? 1 : 0, t.chassis.pos[0] - x0)
  }
  return { distance: t.chassis.pos[1] - y0, seconds: t.time - t0, off, chamberFull, stalled: !t.engine.running, rec }
}

// ---------------------------------------------------------------------------------------------------------------------
// The engine brake on the road: gear 14 at 60 km/h downhill, no pedal, Real (the clutch up)
// ---------------------------------------------------------------------------------------------------------------------

export function engineBrakeRoad(grade: number, ballast: number, stalk: number, seconds = 90, gear = 14) {
  const g = slopeGround(grade)
  const t = new Truck({ ballast })
  t.reset(g, 0, 0, DOWNHILL, { gear, kmh: 60, assist: Assist.ultra, parked: false })
  const c = t.controls
  c.parkBrake = 0
  c.clutch = 0
  c.throttle = 0
  c.engineBrake = stalk
  select(t, gear, 0)
  const rec = new Recorder(['t', 'kmh', 'rpm', 'brakeTorque'])
  let most = 0, n = 0
  t.run(g, seconds, () => {
    most = Math.max(most, t.speedKmh)
    if (n++ % 100 === 0) rec.push(t.time, t.speedKmh, t.rpm, t.engine.brakeTorque)
  })
  return { most, end: t.speedKmh, rpm: t.rpm, rec }
}

// ---------------------------------------------------------------------------------------------------------------------
// Locks on a split slope: 10 % with the left side on ice, empty, 8x8, Helped in L
// ---------------------------------------------------------------------------------------------------------------------

export function splitSlope(position: number, grade = 0.1, seconds = 25) {
  const g = slopeGround(grade, true)
  const t = new Truck()
  // Facing +Y the truck's left is −X: its left wheels on the ice, the right on asphalt.
  t.reset(g, 0, 0, UPHILL, { assist: Assist.helped, frontDrive: 1, parked: true })
  const c = t.controls
  c.frontDrive = 1
  c.locks = position
  select(t, 1)
  t.run(g, 3)
  c.leverForce = 0
  const y0 = t.chassis.pos[1]
  let most = 0
  const rec = new Recorder(['t', 'y', 'kmh', 'rpm', 'lamps'])
  let n = 0
  t.run(g, seconds, () => {
    c.throttle = 0.7
    c.parkBrake = Math.max(0, 1 - (t.time - 3) / 1)
    most = Math.max(most, t.chassis.pos[1] - y0)
    if (n++ % 50 === 0) rec.push(t.time, t.chassis.pos[1] - y0, t.speedKmh, t.rpm, t.driveline.lockLamps)
  })
  return { moved: t.chassis.pos[1] - y0, most, lamps: t.driveline.lockLamps, rec }
}

/**
 * A tight circle on asphalt at a crawl (L, hand throttle 1,000 rpm, full lock), Real, 8x8, with a lock position: the
 * sideways force the tyres take (all eight, summed, N), the propshafts' wind-up (the most torque in the front one, N·m), and
 * the handwheel's effort shown as the steered tyres' aligning lean (their sideways force).
 */
export function lockCircle(position: number, seconds = 20) {
  const t = new Truck()
  t.reset(FLAT, 0, 0, UPHILL, { gear: 1, assist: Assist.ultra, frontDrive: 1, parked: false })
  const c = t.controls
  c.frontDrive = 1
  c.locks = position
  c.parkBrake = 0
  c.steer = 1
  select(t, 1, 0)
  t.run(FLAT, 2)
  c.handThrottle = 1000
  let fy = 0, steered = 0, wind = 0, n = 0
  t.run(FLAT, seconds, () => {
    c.clutch = Math.max(0, 1 - (t.time - 2) / 3)
    if (t.time > 8) {
      let a = 0, b = 0
      for (let i = 0; i < 8; i++) { a += Math.abs(t.chassis.fy[i]); if (i < 4) b += Math.abs(t.chassis.fy[i]) }
      fy += a; steered += b; n++
      wind = Math.max(wind, Math.abs(t.driveline.propTorque(Prop.front)))
    }
  })
  return { fy: fy / n, steeredFy: steered / n, wind, lamps: t.driveline.lockLamps, kmh: t.speedKmh }
}

// ---------------------------------------------------------------------------------------------------------------------
// The same drive twice; a snapshot put back goes on the same
// ---------------------------------------------------------------------------------------------------------------------

/** A varied scripted drive on `ground` from (x, y, heading), Automatic then Helped, steering and braking: the final state. */
export function scriptedDrive(ground: Ground, seconds: number, at: [number, number, number] = [0, 0, UPHILL], snapAt = -1) {
  const t = new Truck()
  t.reset(ground, at[0], at[1], at[2], { assist: Assist.automatic })
  const c = t.controls
  c.parkBrake = 0
  c.leverY = 1
  let snap: Float64Array | null = null
  const snapControls = new Float64Array(CONTROL_KEYS.length)
  const n = Math.round(seconds / BODY_STEP)
  for (let k = 0; k < n; k++) {
    const s = k * BODY_STEP
    c.throttle = s < 1 ? 0 : 0.5 + 0.5 * Math.sin(s * 0.37)
    c.brake = Math.sin(s * 0.21) > 0.93 ? 0.6 : 0
    c.steer = 0.4 * Math.sin(s * 0.13)
    c.assist = s % 120 < 70 ? Assist.automatic : Assist.helped
    if (c.assist === Assist.helped) select(t, 6, 1)
    else { c.leverX = 0; c.leverY = 1; c.leverForce = 0 }
    c.locks = s % 50 > 40 ? 1 : 0
    c.engineBrake = c.throttle < 0.2 ? 2 : 0
    c.key = t.engine.running ? 1 : 2
    if (k === snapAt) { snap = t.snapshot(); packControls(c, snapControls) }
    t.step(ground)
  }
  return { state: t.snapshot(), snap, snapControls, truck: t }
}

/** Goes on from a snapshot with the same script: the final state. */
export function resumeDrive(ground: Ground, seconds: number, from: Float64Array, controls: Float64Array, fromStep: number) {
  const t = new Truck()
  t.restore(from)
  const c = t.controls
  // The driver's own controls are not in the state (they are the replay's record): put back as they were.
  unpackControls(controls, 0, c)
  const n = Math.round(seconds / BODY_STEP)
  for (let k = fromStep; k < n; k++) {
    const s = k * BODY_STEP
    c.throttle = s < 1 ? 0 : 0.5 + 0.5 * Math.sin(s * 0.37)
    c.brake = Math.sin(s * 0.21) > 0.93 ? 0.6 : 0
    c.steer = 0.4 * Math.sin(s * 0.13)
    c.assist = s % 120 < 70 ? Assist.automatic : Assist.helped
    if (c.assist === Assist.helped) select(t, 6, 1)
    else { c.leverX = 0; c.leverY = 1; c.leverForce = 0 }
    c.locks = s % 50 > 40 ? 1 : 0
    c.engineBrake = c.throttle < 0.2 ? 2 : 0
    c.key = t.engine.running ? 1 : 2
    t.step(ground)
  }
  return t.snapshot()
}

/** Milliseconds a body step takes on `ground` (after a warm-up), and so a 60 Hz frame (16.7 steps). */
export function cost(ground: Ground, at: [number, number, number], seconds = 20) {
  const { truck: t } = scriptedDrive(ground, 3, at)
  const n = Math.round(seconds / BODY_STEP)
  const t0 = performance.now()
  for (let k = 0; k < n; k++) t.step(ground)
  const ms = (performance.now() - t0) / n
  return { stepMs: ms, frameMs: ms * (1000 / 60) * BODY_STEP * 1000 }
}

/** A pull at the coupling (3.12, again with the whole truck): the acceleration from rest in neutral, m/s². */
export function couplingPull(force = 10000) {
  const t = new Truck()
  t.reset(FLAT, 0, 0, UPHILL, { assist: Assist.ultra, parked: false })
  t.controls.parkBrake = 0
  t.run(FLAT, 1)
  const e = (t.external = newExternalLoad())
  e.point.set([0, 1.0, -4.5])
  e.force.set([0, 0, force])
  const v0 = t.speed
  t.run(FLAT, 2)
  return (t.speed - v0) / 2
}
