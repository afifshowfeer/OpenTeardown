/**
 * The engine and clutch on the bench (phase 1), joined to one of three loads behind the clutch:
 *
 * - `dyno`: an absorber holds the crank at a set rpm; what the engine makes is measured. The clutch is not used.
 * - `free`: the gearbox's input shaft on its own (neutral), so the engine revs freely or holds a load on the crank
 *   (a power take-off: `crankLoad`).
 * - `road`: the input shaft geared rigidly to the truck on a road (a gear held in, until phase 2's gearbox): its mass
 *   reflected through the ratio, the grade, air drag, rolling resistance and the service brakes at the wheels. Power
 *   through the driveline loses `eta` going to the wheels and the same coming back (on the overrun the losses help
 *   hold the truck). Rolling resistance and brakes are friction, treated implicitly (contracts.ts `addFriction`).
 *
 * One step is DRIVELINE_STEP. The engine and clutch live in a state buffer as they will in the truck; the rig's own
 * shaft and road speed live in it too, so a determinism test can compare whole buffers.
 */

import { CLUTCH, G, TYRE, AERO } from '../../../src/spec.ts'
import { DRIVELINE_STEP, HOLD, StateLayout } from '../../../src/sim/contracts.ts'
import { Engine, type EngineInputs } from '../../../src/sim/engine.ts'
import { Clutch, clutchEngagement } from '../../../src/sim/clutch.ts'
import { RPM } from '../../../src/sim/table.ts'

export interface RoadLoad {
  mass: number
  /** Rise over run, positive uphill in the direction of travel. */
  grade: number
  /** Overall ratio, input shaft to wheels (gearbox × axle), and the driveline's efficiency. */
  ratio: number
  eta: number
  /** Rolling coefficient; Cd·A, m². */
  rolling?: number
  cda?: number
}

export type Load = { kind: 'dyno'; rpm: number } | { kind: 'free' } | ({ kind: 'road' } & RoadLoad)

export interface RigInputs extends Omit<EngineInputs, 'clutchEngagement' | 'speedKmh'> {
  /** Clutch pedal, 0 up to 1 floored. */
  clutch: number
  /** Service brakes at the wheels, total N·m of friction capacity. */
  brake: number
  /** Torque taken from the crank by something else (a power take-off pump), N·m: it only resists turning, and stops with it. */
  crankLoad: number
}

export function newRigInputs(p: Partial<RigInputs> = {}): RigInputs {
  return { throttle: 0, stalk: 0, key: 1, handThrottle: 0, clutch: 0, brake: 0, crankLoad: 0, ...p }
}

const R = TYRE.rollingRadius

export class Powertrain {
  readonly layout = new StateLayout()
  readonly engine: Engine
  readonly clutch: Clutch
  readonly buffer: Float64Array
  load: Load
  time = 0
  private readonly rig: Float64Array

  constructor(load: Load) {
    this.engine = new Engine(this.layout)
    this.clutch = new Clutch(this.layout)
    const rigSlice = this.layout.reserve('rig', 1)
    this.buffer = this.layout.allocate()
    this.engine.bind(this.layout, this.buffer)
    this.clutch.bind(this.layout, this.buffer)
    this.rig = this.layout.view(this.buffer, rigSlice)
    this.engine.reset()
    this.clutch.reset()
    this.load = load
  }

  /** The gearbox input shaft, rad/s. */
  get input() { return this.rig[0] }
  set input(w: number) { this.rig[0] = w }

  /** Road speed, m/s (road load only). */
  get speed() {
    return this.load.kind === 'road' ? (this.rig[0] / this.load.ratio) * R : 0
  }
  get speedKmh() { return this.speed * 3.6 }

  /** Sets the truck rolling at a speed with the engine and input turning with it (clutch up). */
  rollAt(kmh: number) {
    if (this.load.kind !== 'road') throw new Error('rollAt needs a road load')
    this.rig[0] = ((kmh / 3.6) / R) * this.load.ratio
    this.engine.omega = this.rig[0]
  }

  step(i: RigInputs, h = DRIVELINE_STEP) {
    const e = this.engine
    const c = this.clutch
    const load = this.load
    e.computeTorque(h, {
      throttle: i.throttle, stalk: i.stalk, key: i.key, handThrottle: i.handThrottle,
      clutchEngagement: load.kind === 'dyno' ? 1 : clutchEngagement(i.clutch), speedKmh: this.speedKmh,
    })
    this.time += h
    if (load.kind === 'dyno') {
      e.omega = load.rpm / RPM
      return
    }
    const we = e.omega
    const wi = this.rig[0]
    const tc = c.computeTorque(i.clutch, we, wi)
    // Behind the clutch the road load is "in gear"; the free shaft is the box in neutral, the truck standing.
    const brakeCap = c.brakeCapacity(i.clutch, load.kind === 'free')
    let J = CLUTCH.inputInertia
    let torque = tc
    let friction = brakeCap
    if (load.kind === 'road') {
      const ratio = load.ratio
      const theta = Math.atan(load.grade)
      const v = (wi / ratio) * R
      // Power to the wheels loses eta; coming back from them it loses eta again.
      torque = tc * (tc * wi >= 0 ? load.eta : 1 / load.eta)
      const grade = load.mass * G * Math.sin(theta)
      const drag = 0.5 * AERO.density * (load.cda ?? AERO.cda) * v * Math.abs(v)
      torque -= ((grade + drag) * R) / ratio
      friction += ((load.rolling ?? 0.006) * load.mass * G * Math.cos(theta) * R + i.brake) / ratio
      J += (load.mass * R * R + 8 * TYRE.wheelInertia) / (ratio * ratio)
    }
    const rate = friction / Math.max(Math.abs(wi), HOLD)
    this.rig[0] = (J * wi + h * torque) / (J + h * rate)
    e.integrate(h, tc, i.crankLoad * Math.tanh(e.omega / 2))
    c.heat(h, we, wi, brakeCap, load.kind === 'road' && Math.abs(this.speed) > 0.3)
  }

  /** Runs for `seconds` with inputs that may change over time; calls `each` every `every` s with the time. */
  run(seconds: number, inputs: (t: number) => RigInputs, each?: (t: number) => void, every = 0.01) {
    const end = this.time + seconds
    let next = this.time
    while (this.time < end - 1e-12) {
      this.step(inputs(this.time))
      if (each && this.time >= next - 1e-12) {
        each(this.time)
        next += every
      }
    }
  }
}
