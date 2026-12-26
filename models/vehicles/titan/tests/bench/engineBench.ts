/**
 * Phase 1's bench scenarios for the engine and clutch, each recorded for a plot: the dyno sweeps, the turbo's spool, the
 * governor's droop, the engine brake's stages and its cut, the descents, idle under a load step and a laden hill start.
 * The tests (engine.test.ts, clutch.test.ts) check the same rigs against section 4; these record what they do.
 */

import { AXLE_RATIO, BALLAST, ENGINE, FORWARD, MASS, TARGETS, gearboxRatio } from '../../src/spec.ts'
import { fullTorque } from '../../src/sim/engine.ts'
import { RPM } from '../../src/sim/table.ts'
import { efficiency } from './handCalc.ts'
import { Powertrain, newRigInputs, type RigInputs } from './lib/powertrain.ts'
import { Recorder } from './lib/record.ts'

export const EMPTY = MASS.total
export const LADEN = MASS.total + BALLAST.mass[2]

/** A forward gear's overall ratio (gearbox × axle) and efficiency, 1 to 18. */
export function gear(n: number) {
  const g = FORWARD[n - 1]
  return { ratio: gearboxRatio(g.lever, g.range, g.split) * AXLE_RATIO, eta: efficiency(g.lever, g.range, g.split) }
}

export function dynoAt(rpm: number) {
  const p = new Powertrain({ kind: 'dyno', rpm })
  p.engine.startRunning()
  return p
}

export function freeShaft() {
  const p = new Powertrain({ kind: 'free' })
  p.engine.startRunning()
  p.input = p.engine.omega // in neutral, clutch up: the input turns with the engine
  return p
}

export function onRoad(mass: number, grade: number, n: number) {
  const p = new Powertrain({ kind: 'road', mass, grade, ...gear(n) })
  p.engine.startRunning()
  return p
}

const inputs = (p: Partial<RigInputs> = {}) => () => newRigInputs(p)

/** Steady full load across the rpm range on the dyno: flywheel torque and power, and the table for comparison. */
export function fullLoadSweep(from = 600, to = 2200, step = 25) {
  const rec = new Recorder(['rpm', 'torque', 'kw', 'table', 'boost', 'gkwh'])
  for (let r = from; r <= to + 1e-9; r += step) {
    const p = dynoAt(r)
    p.run(6, inputs({ throttle: 1 }))
    const e = p.engine
    rec.push(r, e.torque, e.power / 1000, fullTorque(r), e.turbo.boost, e.power > 1 ? (e.fuelRate * 3.6e9) / e.power : 0)
  }
  return rec
}

/** Floored from a closed accelerator at each rpm held on the dyno: boost and torque against time. */
export function spool(rpm: number, seconds = 4) {
  const p = dynoAt(rpm)
  p.run(3, inputs())
  const rec = new Recorder(['t', 'boost', 'torque', 'share'])
  const t0 = p.time
  rec.push(0, p.engine.turbo.boost, p.engine.torque, p.engine.torque / fullTorque(rpm))
  p.run(seconds, inputs({ throttle: 1 }), () => rec.push(p.time - t0, p.engine.turbo.boost, p.engine.torque, p.engine.torque / fullTorque(rpm)), 0.01)
  return rec
}

/** Full accelerator against each load on the crank (free shaft): the steady speed it settles at. The governor's droop. */
export function droop(step = 50) {
  const rec = new Recorder(['load', 'rpm'])
  for (let load = 0; load <= 2000; load += step) {
    const p = freeShaft()
    p.run(1, inputs({ throttle: 1 }))
    p.run(6, inputs({ throttle: 1, crankLoad: load }))
    if (!p.engine.running || p.engine.rpm < ENGINE.governorStart - 150) break
    rec.push(load, p.engine.rpm)
  }
  return rec
}

/** A free-revving snap: floored from idle with no load for 4 s, then let go. */
export function snap() {
  const p = freeShaft()
  const rec = new Recorder(['t', 'rpm', 'torque', 'boost'])
  p.run(10, (t) => newRigInputs({ throttle: t >= 1 && t < 5 ? 1 : 0 }), () => rec.push(p.time, p.engine.rpm, p.engine.torque, p.engine.turbo.boost), 0.01)
  return rec
}

/** The engine brake's retarding torque on the dyno at each rpm for each stalk position (0 off: friction and pumping alone). */
export function brakeStages(from = 600, to = 2300, step = 25) {
  const rec = new Recorder(['rpm', 'off', 'stage0', 'stage1', 'stage2'])
  for (let r = from; r <= to + 1e-9; r += step) {
    const row = [r]
    for (let stalk = 0; stalk <= 3; stalk++) {
      // Coming down from above, as on a descent, so the hysteresis band shows the brake still on down to 900.
      const p = dynoAt(r + 100)
      p.run(0.3, inputs({ stalk }))
      p.load = { kind: 'dyno', rpm: r }
      p.run(0.3, inputs({ stalk }))
      row.push(-p.engine.torque)
    }
    rec.push(...row)
  }
  return rec
}

/** Stage 2 on a laden descent at 60 km/h in gear 14; the accelerator touched at 2 s, the clutch pressed at 4 s. */
export function brakeCut() {
  const p = onRoad(LADEN, -TARGETS.engineBrakeLaden, 14)
  p.rollAt(60)
  const rec = new Recorder(['t', 'brake', 'throttle', 'clutch', 'rpm'])
  const script = (t: number) => newRigInputs({
    stalk: 3,
    throttle: t >= 2 && t < 2.6 ? 0.1 : 0,
    clutch: t >= 4 && t < 4.6 ? 0.5 : 0,
  })
  p.run(6, script, () => {
    const i = script(p.time)
    rec.push(p.time, p.engine.brakeTorque, i.throttle, i.clutch, p.engine.rpm)
  }, 0.002)
  return rec
}

/** A descent from 60 km/h in gear 14, no pedal, the stalk held; stops early if the engine over-revs (the driver would brake). */
export function descent(mass: number, grade: number, stalk: number, seconds = 60) {
  const p = onRoad(mass, -grade, 14)
  p.rollAt(60)
  const rec = new Recorder(['t', 'kmh', 'rpm', 'brake'])
  rec.push(0, p.speedKmh, p.engine.rpm, p.engine.brakeTorque)
  const end = p.time + seconds
  while (p.time < end - 1e-9 && p.engine.rpm < 2600) {
    p.run(0.05, inputs({ stalk }))
    rec.push(p.time, p.speedKmh, p.engine.rpm, p.engine.brakeTorque)
  }
  return rec
}

/** Idling; a load on the crank (a pump) switched on at 1 s and off at 5 s. */
export function idleStep(load: number) {
  const p = freeShaft()
  const rec = new Recorder(['t', 'rpm', 'demand', 'boost'])
  p.run(8, (t) => newRigInputs({ crankLoad: t >= 1 && t < 5 ? load : 0 }), () => rec.push(p.time, p.engine.rpm, p.engine.demand, p.engine.turbo.boost), 0.005)
  return { rec, stalled: !p.engine.running }
}

/**
 * A laden hill start on 25 % (in L low unless `inGear` says otherwise): the service brakes held, the clutch let up over `slip` s, the accelerator at
 * `throttle` from 0.3 s (or the hand throttle holding `handThrottle` rpm), the brakes let go once the clutch is taking the load.
 */
export function hillStart(slip: number, throttle: number, seconds = 12, inGear = 1, handThrottle = 0) {
  const p = onRoad(LADEN, TARGETS.hillLaden, inGear)
  const brake = 60000
  const rec = new Recorder(['t', 'kmh', 'rpm', 'inputRpm', 'clutchC', 'clutchNm', 'pedal'])
  p.run(1, inputs({ clutch: 1, brake }))
  const t0 = p.time
  const script = (t: number) => {
    const x = Math.min(1, (t - t0) / slip)
    return newRigInputs({ clutch: 1 - x, throttle: t - t0 > 0.3 ? throttle : 0, brake: x < 0.45 ? brake : 0, handThrottle })
  }
  p.run(seconds, script, () => {
    rec.push(p.time - t0, p.speedKmh, p.engine.rpm, p.input * RPM, p.clutch.temperature, p.clutch.torque, script(p.time).clutch)
  }, 0.01)
  return { rec, p }
}
