/**
 * A small real-time model of the drivetrain: engine, clutch, gearbox, final drive and the car.
 *
 * Three things turn: the crankshaft (engine), the gearbox input shaft (behind the clutch) and
 * the road wheels. The clutch passes torque between the first two by friction; in gear, the
 * input shaft is geared rigidly to the wheels. All values are SI (rad/s, N·m, kg, m) and
 * illustrative: the car is fictional.
 */

import { BrakeSystem } from './braking.ts'

export type Gear = 'R' | 'N' | 1 | 2 | 3 | 4 | 5
export const GEARS: Gear[] = ['R', 'N', 1, 2, 3, 4, 5]

export interface Pedals {
  /** 0 = up, 1 = floored. */
  throttle: number
  /** 0 = up (clutch engaged), 1 = down (clutch released from the flywheel). */
  clutch: number
  brake: number
}

export interface DrivetrainSpec {
  gearRatios: number[]
  reverseRatio: number
  finalDrive: number
  wheelRadius: number
  mass: number
}

export const DEFAULT_SPEC: DrivetrainSpec = {
  gearRatios: [3.42, 1.95, 1.28, 0.95, 0.76],
  reverseRatio: 3.111,
  finalDrive: 4.06,
  wheelRadius: 0.31,
  mass: 1150,
}

export type EngineState = 'off' | 'cranking' | 'running'
export type ClutchState = 'engaged' | 'slipping' | 'disengaged'

const RPM = 60 / (2 * Math.PI)
export const J_ENGINE = 0.1 // crankshaft, flywheel and pressure plate
const J_INPUT = 0.04 // clutch disc, input shaft and the gears it carries
const J_WHEEL = 1.0 // each road wheel with its brake rotor
const CLUTCH_CAPACITY = 230 // N·m with the pedal up: more than the engine can make
/** Below this the tyres no longer slip on the road but stick to it, m/s: the brakes then hold the car by their own friction. */
const STICK = 0.3
export const IDLE_RPM = 850
/** The rev limiter. */
export const LIMIT_RPM = 6400
const STALL_RPM = 380
const START_RPM = 650
const STEP = 1 / 4000 // the clutch is a stiff coupling, so the model takes small steps
/** The driveline's own step, for callers that sub-step it themselves (the test drive). */
export const DRIVELINE_STEP = STEP
/** Closed-throttle pumping loss at 3000 rpm, N·m (test drive only: engine braking, TEST_DRIVE 4.5). */
const PUMPING = 25
/** What turning the engine costs, N·m, at `rpm`: rubbing and pumps; and the test drive's pumping loss, more the more the throttle is shut. */
export const engineFriction = (rpm: number) => (7 + 0.0032 * Math.abs(rpm)) * Math.tanh(rpm / RPM / 2)
export const pumpingLoss = (rpm: number, throttle: number) => PUMPING * (1 - throttle) * Math.min(2, Math.abs(rpm) / 3000) * Math.tanh(rpm / RPM / 2)

/**
 * Where the idle control holds the throttle at `rpm`, 0 to 1. It also catches the engine when a load pulls it down, as modern
 * cars do. `open` is what it stands at with the revs where they should be.
 */
export const idleThrottle = (rpm: number, open = 0.16) => Math.min(0.7, Math.max(0, open + 0.004 * (IDLE_RPM - rpm)))

/** Full-throttle torque in N·m: 112 N·m peak at 4400 rpm, as in the engine's data. */
export function fullLoadTorque(rpm: number) {
  const shape = 1 - ((rpm - 4400) / 6500) ** 2
  return 112 * Math.max(0.4, shape)
}

/** Share of full clamping force at a pedal position: it starts to bite at 90 % travel and
 * builds gradually, so the last part of the pedal's travel gives fine control. */
export function clutchEngagement(pedal: number) {
  const e = Math.min(1, Math.max(0, (0.9 - pedal) / 0.6))
  return e * e
}

/** Below this the anti-stall stops the clutch coming up, and below the lower figure eases it back down. */
const HOLD_RPM = 760
const BACK_RPM = 650

/** Where the anti-stall holds the clutch slipping (44 % of full clamping) until the gearbox side is up to speed. */
const SLIP_PEDAL = 0.5

/** How fast the anti-stall's foot presses the clutch when the car is stopping in gear, per second. */
const STOP_PRESS = 6

/**
 * Where the clutch pedal is after dt seconds of coming up at `rate` per second. With anti-stall it does what a
 * driver's left foot does when the engine starts to labour: waits at the biting point until the revs recover.
 * `stopping` (brake on, accelerator off) is a driver coming to a stop in gear: once the revs fall towards idle the
 * foot presses the clutch quickly and keeps it down, as it does when the clutch is fully up and the revs sag.
 */
export function releaseClutch(car: Pick<Drivetrain, 'state' | 'gear' | 'rpm' | 'input'>, pedal: number, rate: number, dt: number, antiStall: boolean, stopping = false) {
  const up = Math.max(0, pedal - rate * dt)
  if (!antiStall || car.state !== 'running' || car.gear === 'N') return up
  if (stopping && car.rpm < HOLD_RPM + 150) return Math.min(1, pedal + STOP_PRESS * dt)
  if (clutchEngagement(up) < 0.01) return up
  if (car.rpm < HOLD_RPM && clutchEngagement(pedal) > 0.9) return Math.min(1, pedal + STOP_PRESS * dt)
  // Back down gently just below the figure, faster the nearer the revs are to stalling.
  if (car.rpm < BACK_RPM) return Math.min(1, pedal + (0.5 + 10 * Math.min(1, (BACK_RPM - car.rpm) / (BACK_RPM - STALL_RPM))) * dt)
  if (car.rpm < HOLD_RPM) return pedal
  // Until the gearbox side turns fast enough to keep the engine running, the foot keeps the clutch slipping: let
  // all the way up, the wheels would drag the revs down faster than any foot could catch them.
  if (Math.abs(car.input) * RPM < HOLD_RPM && up < SLIP_PEDAL) return Math.max(up, Math.min(pedal, SLIP_PEDAL))
  return up
}

/** Options for the test drive's extended driveline (TEST_DRIVE 4.5). Leaving them out gives the Drive view's model. */
export interface DrivetrainOptions {
  /**
   * End the driveline at an open differential with two front wheels, each loaded by whatever the caller puts in
   * `load` (tyre, brake, rolling resistance), and add closed-throttle engine braking. The car's mass, road load and
   * brakes inside `Drivetrain` are then not used.
   */
  differential?: boolean
}

/**
 * Torque on each front wheel from outside the driveline (N·m, positive turning it forwards), and how fast it falls
 * as the wheel speeds up (N·m per rad/s, ≥ 0). The stiffness lets the step treat tyre and brake implicitly, so a
 * stiff tyre or a clamped brake cannot make the wheel speed oscillate.
 */
export interface WheelLoad {
  torqueL: number
  torqueR: number
  stiffL: number
  stiffR: number
}

export class Drivetrain {
  readonly spec: DrivetrainSpec
  /** True when built with the open differential (test drive). */
  readonly differential: boolean
  /** Front wheel speeds with the differential, rad/s; `wheel` is then the carrier: their average. */
  wheelL = 0
  wheelR = 0
  /** Outside torques on the front wheels, set by the caller before each step (differential only). */
  load: WheelLoad = { torqueL: 0, torqueR: 0, stiffL: 0, stiffR: 0 }
  /** Closed-throttle pumping loss being taken from the engine, N·m (differential only). */
  pumpingTorque = 0
  engine = 0 // crankshaft, rad/s
  input = 0 // gearbox input shaft, rad/s
  wheel = 0 // road wheels, rad/s (positive = forwards)
  gear: Gear = 'N'
  state: EngineState = 'off'
  /** Torque the clutch is passing from the engine to the gearbox, N·m. */
  clutchTorque = 0
  engineTorque = 0
  /** Torque from burning fuel, before friction, N·m. */
  combustionTorque = 0
  /** The work burning fuel has done so far, J, summed every step (what the watchdog takes the engine to have given). */
  combustionWork = 0
  /** Torque of the brakes at the four wheels together, N·m. */
  brakeTorque = 0
  /** Heat of the front brake discs, K above the air. A plain figure: the bug recorder writes the state back into it (bugRecorder.ts). */
  brakeHeat = 0
  /** The Brakes view's own brakes under this car, so the same pedal stops it alike (the test drive has a set of its own). */
  readonly brakes: BrakeSystem | null
  /** Heat built up in the clutch by slipping, 0..1. */
  clutchHeat = 0
  message = ''
  messageTime = 0
  private crankTime = 0
  private wantStart = false

  constructor(spec: DrivetrainSpec = DEFAULT_SPEC, options: DrivetrainOptions = {}) {
    this.spec = spec
    this.differential = options.differential ?? false
    this.brakes = this.differential ? null : new BrakeSystem()
  }

  /** Overall reduction from input shaft to wheels in the current gear; null in neutral. */
  get reduction(): number | null {
    if (this.gear === 'N') return null
    if (this.gear === 'R') return -this.spec.reverseRatio * this.spec.finalDrive
    return this.spec.gearRatios[this.gear - 1] * this.spec.finalDrive
  }

  /** Petrol burnt, g/s: the combustion power over about 30 % efficiency and 43 MJ/kg. */
  get fuelFlow() {
    if (this.state !== 'running') return 0
    return (Math.max(0, this.combustionTorque * this.engine) / (0.3 * 43e6)) * 1000
  }

  get rpm() {
    return this.engine * RPM
  }
  get speedKmh() {
    return this.wheel * this.spec.wheelRadius * 3.6
  }
  /** Output shaft speed: always geared to the wheels through the final drive. */
  get outputShaft() {
    return this.wheel * this.spec.finalDrive
  }

  clutchState(pedals: Pedals): ClutchState {
    const e = clutchEngagement(pedals.clutch)
    if (e < 0.01) return 'disengaged'
    return Math.abs(this.engine - this.input) * RPM > 40 ? 'slipping' : 'engaged'
  }

  say(message: string) {
    this.message = message
    this.messageTime = 3
  }

  /** Turns the key: starts a stopped engine, or switches a running one off. */
  ignition(pedals: Pedals) {
    if (this.state !== 'off') {
      this.state = 'off'
      this.wantStart = false
      this.say('Engine switched off.')
      return
    }
    if (this.gear !== 'N' && pedals.clutch < 0.7) {
      this.say('Press the clutch, or select neutral, before starting.')
      return
    }
    this.state = 'cranking'
    this.crankTime = 0
    this.wantStart = true
    this.say('Starter motor turning the engine over…')
  }

  /** Moves the gear lever. Gears only engage with the clutch pressed, as in a real car. */
  selectGear(gear: Gear, pedals: Pedals): boolean {
    if (gear === this.gear) return true
    if (gear !== 'N' && pedals.clutch < 0.7) {
      this.say('Grrrind! Press the clutch before selecting a gear.')
      return false
    }
    if (gear === 'R' && this.speedKmh > 2) {
      this.say('Stop the car before selecting reverse.')
      return false
    }
    if (gear !== 'N' && gear !== 'R' && this.speedKmh < -2) {
      this.say('Stop the car before selecting a forward gear.')
      return false
    }
    this.gear = gear
    // The synchroniser brings the input shaft to the speed of the gear it is locking. In the test drive it does so by
    // friction against the front wheels, so the turning they and the shaft have together is kept (it slows or speeds the
    // wheels, and the tyres pass that on to the car). Before, the shaft was simply set to its new speed: a change down with the
    // wheels spinning in the air made 21 kJ from nothing, which the clutch then put into the engine.
    const reduction = this.reduction
    if (reduction !== null) {
      if (this.differential) {
        const w = (2 * J_WHEEL * this.wheel + J_INPUT * reduction * this.input) / (2 * J_WHEEL + J_INPUT * reduction * reduction)
        this.wheelL += w - this.wheel
        this.wheelR += w - this.wheel
        this.wheel = w
      }
      this.input = this.wheel * reduction
    }
    return true
  }

  /** Advances the model by dt seconds of real time. */
  update(dt: number, pedals: Pedals) {
    const steps = Math.max(1, Math.ceil(dt / STEP))
    const h = dt / steps
    for (let i = 0; i < steps; i++) this.step(h, pedals)
    this.messageTime = Math.max(0, this.messageTime - dt)
  }

  private step(h: number, pedals: Pedals) {
    const { spec } = this
    const rpm = this.engine * RPM

    // Engine: combustion, the idle controller, the rev limiter, friction and the starter.
    let combustion = 0
    if (this.state === 'running') {
      const throttle = Math.max(pedals.throttle, idleThrottle(rpm))
      combustion = rpm > LIMIT_RPM ? 0 : throttle * fullLoadTorque(rpm)
    }
    let starter = 0
    if (this.state === 'cranking') {
      this.crankTime += h
      starter = rpm < 350 ? 55 : 25
      if (rpm > START_RPM && this.wantStart) {
        this.state = 'running'
        this.say('Engine running at idle.')
      } else if (this.crankTime > 2.5) {
        this.state = 'off'
        this.say('The engine would not start: press the clutch so the starter can turn it.')
      }
    }
    let friction = (7 + 0.0032 * Math.abs(rpm)) * Math.tanh(this.engine / 2)
    if (this.differential) {
      // Engine braking: with the throttle shut the pistons pull against the manifold's vacuum.
      const shut = this.state === 'running' ? 1 - pedals.throttle : 1
      this.pumpingTorque = PUMPING * shut * Math.min(2, Math.abs(rpm) / 3000) * Math.tanh(this.engine / 2)
      friction += this.pumpingTorque
    }
    this.combustionTorque = combustion
    this.combustionWork += Math.max(0, combustion * this.engine) * h
    this.engineTorque = combustion + starter - friction

    // Clutch: friction torque grows with slip up to what the springs allow.
    const capacity = CLUTCH_CAPACITY * clutchEngagement(pedals.clutch)
    this.clutchTorque = capacity * Math.tanh((this.engine - this.input) / 4)

    if (this.differential) {
      this.stepWheels(h)
      this.stepEngine(h)
      return
    }

    // Road loads at the wheels: rolling resistance, air drag and the brakes.
    const v = this.wheel * spec.wheelRadius
    const rolling = 0.012 * spec.mass * 9.81 * spec.wheelRadius * Math.tanh(this.wheel / 0.3)
    const drag = 0.5 * 1.2 * 0.66 * v * Math.abs(v) * spec.wheelRadius
    const carInertia = spec.mass * spec.wheelRadius ** 2 + 4 * J_WHEEL
    this.brakeTorque = this.brake(h, v, pedals.brake, carInertia)
    const road = -(rolling + drag + this.brakeTorque)

    const reduction = this.reduction
    if (reduction === null) {
      // Neutral: the input shaft spins on its own, the car rolls on its own.
      this.input += (h * (this.clutchTorque - 0.4 * Math.tanh(this.input))) / J_INPUT
      this.wheel += (h * road) / carInertia
    } else {
      // In gear: input shaft and wheels turn together, so the car's inertia is felt at the clutch.
      const inertia = J_INPUT + carInertia / reduction ** 2
      const torque = this.clutchTorque + road / reduction
      this.input += (h * torque) / inertia
      this.wheel = this.input / reduction
    }
    this.stepEngine(h)
  }

  /**
   * Torque of the brakes at the wheels, from the pedal through the hydraulics and ABS to the tyres (braking.ts). The wheels here
   * always turn with the car, so the braking the tyres give is felt by car and wheels together, `inertia`.
   */
  private brake(h: number, v: number, pedal: number, inertia: number) {
    const brakes = this.brakes!
    const slowing = brakes.slow(h, v, pedal)
    this.brakeHeat = brakes.axles.front.heat
    if (brakes.axles.front.torque + brakes.axles.rear.torque === 0) return 0
    const torque = (Math.sign(v) * Math.max(0, slowing) * inertia) / this.spec.wheelRadius
    if (Math.abs(v) > STICK) return torque
    const hold = brakes.holding * Math.tanh(this.wheel / 0.12)
    return Math.abs(hold) > Math.abs(torque) ? hold : torque
  }

  /**
   * The open differential (test drive): the carrier's torque is shared equally between the front wheels, which
   * may turn at different speeds, the carrier turning at their average. Each wheel also feels `load`. Solved
   * implicitly in the outside torques' stiffness: (ΔL, ΔR) from the sum and difference equations.
   */
  private stepWheels(h: number) {
    const { torqueL, torqueR, stiffL, stiffR } = this.load
    const reduction = this.reduction
    if (reduction === null) {
      // Neutral: the input shaft spins on its own; the carrier is free, so each wheel turns on its own.
      this.input += (h * (this.clutchTorque - 0.4 * Math.tanh(this.input))) / J_INPUT
      this.wheelL += (h * torqueL) / (J_WHEEL + h * stiffL)
      this.wheelR += (h * torqueR) / (J_WHEEL + h * stiffR)
    } else {
      // In gear: the input shaft turns with the carrier, so its inertia is felt by the sum of the wheels.
      const a = (2 * J_WHEEL + J_INPUT * reduction * reduction) / (2 * h)
      const b = J_WHEEL / h
      const sum = reduction * this.clutchTorque + torqueL + torqueR
      const diff = torqueL - torqueR
      const det = -(a + stiffL) * (b + stiffR) - (a + stiffR) * (b + stiffL)
      const dL = (-sum * (b + stiffR) - (a + stiffR) * diff) / det
      const dR = ((a + stiffL) * diff - (b + stiffL) * sum) / det
      this.wheelL += dL
      this.wheelR += dR
      this.input = (reduction * (this.wheelL + this.wheelR)) / 2
    }
    this.wheel = (this.wheelL + this.wheelR) / 2
    this.brakeTorque = 0
  }

  private stepEngine(h: number) {
    this.engine += (h * (this.engineTorque - this.clutchTorque)) / J_ENGINE

    if (this.state === 'running' && this.engine * RPM < STALL_RPM) {
      this.state = 'off'
      this.say(
        this.gear === 'N'
          ? 'The engine stopped.'
          : Math.abs(this.engine - this.input) * RPM < 150
            // The clutch was fully engaged: the road dragged the revs down (stopping in gear, or too high a gear).
            ? 'Stalled! The revs fell too low in gear. Press the clutch before you stop, or change down, then start again.'
            : 'Stalled! The clutch came up too fast for the engine. Press the clutch and start again.',
      )
    }
    if (this.state === 'off' && Math.abs(this.engine) < 0.5) this.engine *= 0.98

    // Heat: the work done by slipping friction, slowly cooling.
    const slipPower = Math.abs(this.clutchTorque * (this.engine - this.input))
    this.clutchHeat = Math.min(1, Math.max(0, this.clutchHeat + h * (slipPower / 60000 - 0.1 * this.clutchHeat)))
  }
}
