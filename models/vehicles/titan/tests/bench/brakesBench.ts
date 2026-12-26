/**
 * Phase 4's bench scenarios: the air system and the brakes on the drive rig (lib/driverig.ts with `airBrakes`), on the
 * eight-wheel ground. Driven only through the controls, as every driver and assist is. Used by tests/brakes.test.ts and
 * by run.ts's `air` case for the plots.
 */

import { AXLE_Z, BALLAST, BRAKES, G, GEOMETRY, MASS } from '../../src/spec.ts'
import { WHEELS } from '../../src/sim/contracts.ts'
import { Circuit } from '../../src/sim/air.ts'
import { wholeProps } from '../../src/sim/massProps.ts'
import { DriveRig } from './lib/driverig.ts'
import type { GroundSetup } from './lib/eightWheels.ts'
import { Recorder } from './lib/record.ts'

export const EMPTY = MASS.total
export const LADEN = MASS.total + BALLAST.mass[2]
export const LEFT_ON_ICE = [0.1, 1, 0.1, 1, 0.1, 1, 0.1, 1]

export const AIR_COLUMNS = [
  't', 'kmh', 'x', 'rpm', 'pedal', 'service', 'stalk', 'ebrake', 'pFront', 'pRear', 'pPark', 'pAux', 'gallery', 'loaded', 'flow',
  'chFront', 'chRear', 'demandF', 'springCh', 'springT', 'drumFront', 'drumRear', 'capFront', 'capRear', 'absFront', 'absRear',
  'slipFront', 'slipRear', 'low', 'lamp',
]

/** A rig with the air system and brakes, the engine running, in a gear (0 neutral) at a speed, the spring brakes off. */
export function airRig(setup: GroundSetup, gear = 0, kmh = 0, o: { cold?: boolean; frontDrive?: number } = {}) {
  const rig = new DriveRig(setup, { airBrakes: true, startCold: o.cold })
  rig.start(gear, kmh, o.frontDrive ?? 0)
  rig.controls.parkBrake = 0
  if (gear !== 0 && kmh === 0) rig.controls.clutch = 1
  return rig
}

/** The air and brakes columns' values now, in AIR_COLUMNS' order. Front: wheel 0 (1L); rear: wheel 4 (3L). */
export function airValues(rig: DriveRig): number[] {
  const a = rig.airSystem!, b = rig.brakes!
  return [
    rig.time, rig.speedKmh, rig.ground.distance, rig.rpm, rig.controls.brake, b.service, b.stalk, rig.engine.brakeTorque,
    a.frontService, a.rearService, a.parking, a.auxiliary, a.gallery, a.loaded ? 1 : 0, a.flow * 60, b.chamber(0), b.chamber(4),
    b.demand(0), b.springChamber(4), b.springTorque(4), b.drumTemp(0), b.drumTemp(4), b.capacity(0), b.capacity(4), b.absMode(0),
    b.absMode(4), b.slip(0), b.slip(4), a.lowWarning ? 1 : 0, b.springLamp ? 1 : 0,
  ]
}

/** One row of the air and brakes columns. */
export function airRow(rig: DriveRig, rec: Recorder) {
  rec.push(...airValues(rig))
}

/** Runs for `seconds`, recording every `every` s, calling `each` after every step. */
export function airDrive(rig: DriveRig, rec: Recorder, seconds: number, each?: (rig: DriveRig) => void, every = 0.05) {
  let next = rig.time
  rig.run(seconds, () => {
    each?.(rig)
    if (rig.time >= next - 1e-9) {
      airRow(rig, rec)
      next += every
    }
  })
}

// ---- Filling from empty ----------------------------------------------------------------------------------------------

/**
 * A cold start: every tank empty, the engine at `rpm` (idle, or the hand throttle), in neutral, the hand valve released
 * at once. When the parking circuit opens, when the spring brakes let go, when the governor first cuts out.
 */
export function coldStart(rpm = 600, seconds = 600) {
  const rig = airRig({ kind: 'truck' }, 0, 0, { cold: true })
  if (rpm > 600) rig.controls.handThrottle = rpm
  const rec = new Recorder(AIR_COLUMNS)
  const a = rig.airSystem!, b = rig.brakes!
  const at = { parkingOpens: NaN, auxOpens: NaN, released: NaN, cutOut: NaN, warningOff: NaN }
  airDrive(rig, rec, seconds, () => {
    if (Number.isNaN(at.parkingOpens) && a.parking > 0.02) at.parkingOpens = rig.time
    if (Number.isNaN(at.auxOpens) && a.auxiliary > 0.02) at.auxOpens = rig.time
    if (Number.isNaN(at.released) && b.springTorque(4) === 0 && b.springTorque(7) === 0) at.released = rig.time
    if (Number.isNaN(at.cutOut) && !a.loaded) at.cutOut = rig.time
    if (Number.isNaN(at.warningOff) && !a.lowWarning && rig.time > 1) at.warningOff = rig.time
  }, 1)
  return { rig, rec, at }
}

// ---- Stops -----------------------------------------------------------------------------------------------------------

/** Wheel loads, N, for a centre of mass, on a grade (rise over run; negative facing downhill): the front pair and the
 *  bogie as two supports, each shared equally by its two axles, the weight moving towards the lower end. As the ground
 *  takes each load times the grade's cosine, the shares are given over cos. */
export function gradeLoads(ballast: number, grade = 0) {
  const p = wholeProps(ballast)
  const zFront = (AXLE_Z[0] + AXLE_Z[1]) / 2
  const span = zFront - GEOMETRY.bogieZ
  const W = p.mass * G
  const bogie = (zFront - p.cg[2]) / span + (grade * p.cg[1]) / span
  const front = 1 - bogie
  const out: number[] = []
  for (let a = 0; a < 4; a++) out.push(((a < 2 ? front : bogie) * W) / 4, ((a < 2 ? front : bogie) * W) / 4)
  return { loads: out, mass: p.mass }
}

export interface StopOptions {
  kmh?: number
  ballast?: number
  abs?: boolean
  grip?: number | readonly number[]
  /** Seconds before the pedal goes down (so the plot shows the air lag). */
  lead?: number
}

/** A full stop on the flat in neutral, the pedal floored: distance from the pedal, time, and the yaw moment's peak. */
export function stop(o: StopOptions = {}) {
  const kmh = o.kmh ?? 80
  const { loads, mass } = gradeLoads(o.ballast ?? 0)
  const rig = airRig({ kind: 'truck', mass, load: loads, grip: o.grip }, 0, kmh)
  rig.brakes!.absEnabled = o.abs ?? true
  const rec = new Recorder([...AIR_COLUMNS, ...Array.from({ length: WHEELS }, (_, i) => `slip${i}`), 'yaw'])
  const lead = o.lead ?? 0.2
  let x0 = 0, t0 = 0, done = NaN, xDone = NaN, yawPeak = 0
  let next = 0
  const half = GEOMETRY.track / 2
  rig.run(lead + 12, () => {
    if (rig.time >= lead && rig.controls.brake === 0) {
      rig.controls.brake = 1
      x0 = rig.ground.distance
      t0 = rig.time
    }
    // Yaw moment from the brake forces, N·m, positive turning left: the left wheels (+X) pulling back turn it left.
    let yaw = 0
    for (let i = 0; i < WHEELS; i++) yaw += (i & 1 ? 1 : -1) * half * rig.ground.force[i]
    if (Math.abs(yaw) > Math.abs(yawPeak) && rig.speed > 1) yawPeak = yaw
    if (Number.isNaN(done) && rig.controls.brake > 0 && rig.speed < 0.01) { done = rig.time; xDone = rig.ground.distance }
    if (rig.time >= next - 1e-9) {
      const slips = Array.from({ length: WHEELS }, (_, i) => rig.brakes!.slip(i))
      rec.push(...airValues(rig), ...slips, yaw)
      next += 0.01
    }
  })
  // Distance to the stop (the tyres then rock the truck back a few centimetres).
  return { rig, rec, distance: xDone - x0, time: done - t0, yawPeak, rollBack: xDone - rig.ground.distance }
}

// ---- Pumping the brakes down ------------------------------------------------------------------------------------------

/** The engine off, tanks full: the pedal floored for 1 s and let up for 1 s, until the low air warning. */
export function pumpDown(limit = 40) {
  const rig = airRig({ kind: 'truck' })
  rig.controls.key = 0
  rig.controls.parkBrake = 1
  const rec = new Recorder(AIR_COLUMNS)
  const after: number[] = [rig.airSystem!.frontService]
  let apps = 0
  while (!rig.airSystem!.lowWarning && apps < limit) {
    rig.controls.brake = 1
    airDrive(rig, rec, 1, undefined, 0.02)
    rig.controls.brake = 0
    airDrive(rig, rec, 1, undefined, 0.02)
    apps++
    after.push(rig.airSystem!.frontService)
  }
  return { rig, rec, apps, after }
}

// ---- A long descent ----------------------------------------------------------------------------------------------------

/**
 * Laden (full ballast), in gear 14 at 60 km/h, down a mountain grade (10 %) for `km` (12). The driver holds 60 km/h with
 * the brake pedal (a PI controller at 100 Hz; no accelerator). Without the engine brake: stalk off and blending off, the
 * service brakes alone. With it: the stalk on stage 2 (it holds a laden truck on up to 11.5 %: phase 1), the pedal only
 * for what it leaves. (On 8 % for 10 km the service brakes alone warm the drums to about 260 °C: hot, short of fading.)
 */
export function longDescent(engineBrake: boolean, km = 12, grade = 0.1) {
  const { loads, mass } = gradeLoads(2, -grade)
  const rig = airRig({ kind: 'truck', mass, load: loads, grade: -grade }, 14, 60)
  const c = rig.controls
  c.engineBrake = engineBrake ? 3 : 0
  rig.brakes!.blendEnabled = engineBrake
  const rec = new Recorder(AIR_COLUMNS)
  const target = 60 / 3.6
  let integral = 0
  let k = 0
  let maxDrum = 0, sumPedal = 0, n = 0, maxKmh = 0
  airDrive(rig, rec, (km * 1000) / target, (r) => {
    if (++k % 40 === 0) {
      // 100 Hz driver.
      const err = r.speed - target
      integral = Math.max(-0.5, Math.min(2, integral + err * 0.01))
      c.brake = Math.max(0, Math.min(1, 0.25 * err + 0.08 * integral))
      sumPedal += c.brake
      n++
      for (let i = 0; i < WHEELS; i++) maxDrum = Math.max(maxDrum, r.brakes!.drumTemp(i))
      maxKmh = Math.max(maxKmh, r.speedKmh)
    }
  }, 1)
  let fade = 1
  for (let i = 0; i < WHEELS; i++) fade = Math.min(fade, drumShare(rig.brakes!.drumTemp(i)))
  return { rig, rec, maxDrum, fade, meanPedal: sumPedal / Math.max(1, n), maxKmh, endKmh: rig.speedKmh }
}

function drumShare(c: number) {
  if (c <= BRAKES.fadeStart) return 1
  return 1 - (1 - BRAKES.fadeMin) * Math.min(1, (c - BRAKES.fadeStart) / (BRAKES.fadeEnd - BRAKES.fadeStart))
}

// ---- Spring brakes on a grade -------------------------------------------------------------------------------------------

/**
 * The truck parked on a grade (rise over run, positive facing uphill): the engine off, in neutral, the hand valve applied,
 * let go from rest. Distance it creeps in `seconds`, m (0 when held).
 */
export function springHold(ballast: number, grade: number, seconds = 5) {
  const { loads, mass } = gradeLoads(ballast, grade)
  const rig = new DriveRig({ kind: 'truck', mass, load: loads, grade }, { airBrakes: true })
  rig.start(0, 0, 0)
  rig.brakes!.reset(true)
  rig.controls.parkBrake = 1
  rig.controls.key = 0
  const x0 = rig.ground.distance
  rig.run(seconds)
  return { rig, moved: Math.abs(rig.ground.distance - x0), speed: rig.speed }
}

export { Circuit }
