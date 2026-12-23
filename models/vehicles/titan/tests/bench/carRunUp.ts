/**
 * The bench proved on the car (phase 0 step 5): the Aster A1's own `Drivetrain`, with its open differential as the test
 * drive uses it, on the bench's point-mass road. A scripted driver starts the engine, pulls away in first and changes up
 * through the gears at 6,000 rpm with the clutch. The car's code is imported, not copied, and not changed.
 *
 * The same script runs on any RoadCase: the flat for the run-up, a slope for a hill start, split grip for the open
 * differential spinning its icy wheel.
 */

import { DEFAULT_SPEC, DRIVELINE_STEP, Drivetrain, type Gear, type Pedals } from '../../../aster-a1/src/sim/drivetrain.ts'
import { PointMassRoad, type RoadCase } from './lib/road.ts'
import { addFriction, type WheelLoads } from '../../src/sim/contracts.ts'
import { Recorder } from './lib/record.ts'

const RPM = 60 / (2 * Math.PI)
/** The car's figures (aster-a1 vehicle.ts VEHICLE): 1,150 kg, 62 % on the front axle; asphalt rolling 0.012; Cd·A 0.66. */
const CAR = { mass: 1150, frontShare: 0.62, rolling: 0.012, cda: 0.66 }
/** All four brakes' torque at full pedal (drivetrain.ts BRAKE_CAPACITY), put on the two front wheels the bench has, N·m each. */
const BRAKE = 2900 / 2

export interface RunUpOptions {
  /** Stop at this speed, km/h, or after `seconds`. */
  untilKmh?: number
  seconds?: number
  /** Change up at this rpm. */
  shiftRpm?: number
  /** Highest gear to use. */
  topGear?: 1 | 2 | 3 | 4 | 5
  /** Record every this many seconds. */
  every?: number
}

export function carRunUp(road: RoadCase, o: RunUpOptions = {}) {
  const until = o.untilKmh ?? 150
  const seconds = o.seconds ?? 40
  const shiftRpm = o.shiftRpm ?? 6000
  const topGear = o.topGear ?? 5
  const every = o.every ?? 0.01
  const car = new Drivetrain(DEFAULT_SPEC, { differential: true })
  const wheelLoad = (CAR.mass * 9.81 * CAR.frontShare) / 2
  const world = new PointMassRoad(road, { mass: CAR.mass, wheelLoads: [wheelLoad, wheelLoad], radius: DEFAULT_SPEC.wheelRadius, rolling: CAR.rolling, cda: CAR.cda })
  const pedals: Pedals = { throttle: 0, clutch: 1, brake: 0 }
  const rec = new Recorder(['t', 'kmh', 'rpm', 'inputRpm', 'gear', 'throttle', 'clutch', 'clutchTorque', 'wheelL', 'wheelR', 'slipL', 'slipR'])
  const loads: WheelLoads = { torque: new Float64Array(2), stiff: new Float64Array(2) }
  const shifts: { t: number; gear: Gear; kmh: number }[] = []

  type Phase = 'start' | 'launch' | 'drive' | 'dip' | 'release'
  let phase: Phase = 'start'
  let phaseTime = 0
  let t = 0
  let nextRecord = 0
  car.ignition(pedals)
  const h = DRIVELINE_STEP
  while (t < seconds && world.speed * 3.6 < until) {
    // The driver.
    phaseTime += h
    const rpm = car.rpm
    switch (phase) {
      case 'start':
        pedals.clutch = 1
        pedals.throttle = 0
        pedals.brake = 1
        if (car.state === 'running' && phaseTime > 1.5) {
          car.selectGear(1, pedals)
          shifts.push({ t, gear: 1, kmh: 0 })
          phase = 'launch'
          phaseTime = 0
        }
        break
      case 'launch':
        // Hold about 2,500 rpm with the accelerator and bring the clutch up through the bite over 1.5 s.
        pedals.throttle = Math.max(0, Math.min(1, 0.3 + (2500 - rpm) * 0.002))
        pedals.clutch = Math.max(0, 1 - phaseTime / 1.5)
        // The foot comes off the brake as the clutch starts to bite (a hill start).
        pedals.brake = pedals.clutch > 0.75 ? 1 : 0
        if (pedals.clutch === 0) {
          phase = 'drive'
          phaseTime = 0
        }
        break
      case 'drive':
        pedals.throttle = 1
        pedals.clutch = 0
        if (rpm > shiftRpm && typeof car.gear === 'number' && car.gear < topGear) {
          phase = 'dip'
          phaseTime = 0
        }
        break
      case 'dip':
        pedals.throttle = 0
        pedals.clutch = 1
        if (phaseTime > 0.15 && typeof car.gear === 'number') {
          const next = (car.gear + 1) as Gear
          car.selectGear(next, pedals)
          shifts.push({ t, gear: next, kmh: world.speed * 3.6 })
          phase = 'release'
          phaseTime = 0
        }
        break
      case 'release':
        pedals.clutch = Math.max(0, 1 - phaseTime / 0.35)
        pedals.throttle = Math.min(1, phaseTime / 0.35)
        if (pedals.clutch === 0) {
          phase = 'drive'
          phaseTime = 0
        }
        break
    }

    // The road's tyres on the front wheels, then the car's driveline, then the car.
    world.tyre(0, car.wheelL, loads.torque, loads.stiff)
    world.tyre(1, car.wheelR, loads.torque, loads.stiff)
    addFriction(loads, 0, BRAKE * pedals.brake, car.wheelL)
    addFriction(loads, 1, BRAKE * pedals.brake, car.wheelR)
    car.load.torqueL = loads.torque[0]
    car.load.torqueR = loads.torque[1]
    car.load.stiffL = loads.stiff[0]
    car.load.stiffR = loads.stiff[1]
    car.update(h, pedals)
    world.advance(h)
    t += h
    if (t >= nextRecord) {
      nextRecord += every
      rec.push(t, world.speed * 3.6, car.rpm, car.input * RPM, car.gear === 'N' ? 0 : car.gear === 'R' ? -1 : car.gear, pedals.throttle, pedals.clutch,
        car.clutchTorque, car.wheelL, car.wheelR, world.slip[0], world.slip[1])
    }
  }
  return { rec, shifts, time: t, kmh: world.speed * 3.6, state: car.state, gear: car.gear }
}
