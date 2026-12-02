/**
 * A small real-time model of the drivetrain: engine, clutch, gearbox, final drive and the car.
 *
 * Three things turn: the crankshaft (engine), the gearbox input shaft (behind the clutch) and
 * the road wheels. The clutch passes torque between the first two by friction; in gear, the
 * input shaft is geared rigidly to the wheels. All values are SI (rad/s, N·m, kg, m) and
 * illustrative: the car is fictional.
 */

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
  finalDrive: 3.462,
  wheelRadius: 0.31,
  mass: 1150,
}

export type EngineState = 'off' | 'cranking' | 'running'
export type ClutchState = 'engaged' | 'slipping' | 'disengaged'

const RPM = 60 / (2 * Math.PI)
const J_ENGINE = 0.1 // crankshaft, flywheel and pressure plate
const J_INPUT = 0.04 // clutch disc, input shaft and the gears it carries
const J_WHEEL = 1.0 // each road wheel with its brake rotor
const CLUTCH_CAPACITY = 230 // N·m with the pedal up: more than the engine can make
const BRAKE_CAPACITY = 2900 // N·m at the wheels, all four brakes together
const IDLE_RPM = 850
const LIMIT_RPM = 6400
const STALL_RPM = 380
const START_RPM = 650
const STEP = 1 / 4000 // the clutch is a stiff coupling, so the model takes small steps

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

export class Drivetrain {
  readonly spec: DrivetrainSpec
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
  brakeTorque = 0
  /** 0 = cold, 1 = glowing. */
  brakeHeat = 0
  /** Heat built up in the clutch by slipping, 0..1. */
  clutchHeat = 0
  message = ''
  messageTime = 0
  private crankTime = 0
  private wantStart = false

  constructor(spec: DrivetrainSpec = DEFAULT_SPEC) {
    this.spec = spec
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
    // The synchroniser brings the input shaft to the speed of the gear it is locking.
    const reduction = this.reduction
    if (reduction !== null) this.input = this.wheel * reduction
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
      // Idle control also catches the engine when a load pulls it down, as modern cars do.
      const idle = Math.min(0.7, Math.max(0, 0.16 + 0.004 * (IDLE_RPM - rpm)))
      const throttle = Math.max(pedals.throttle, idle)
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
    const friction = (7 + 0.0032 * Math.abs(rpm)) * Math.tanh(this.engine / 2)
    this.combustionTorque = combustion
    this.engineTorque = combustion + starter - friction

    // Clutch: friction torque grows with slip up to what the springs allow.
    const capacity = CLUTCH_CAPACITY * clutchEngagement(pedals.clutch)
    this.clutchTorque = capacity * Math.tanh((this.engine - this.input) / 4)

    // Road loads at the wheels: rolling resistance, air drag and the brakes.
    const v = this.wheel * spec.wheelRadius
    const rolling = 0.012 * spec.mass * 9.81 * spec.wheelRadius * Math.tanh(this.wheel / 0.3)
    const drag = 0.5 * 1.2 * 0.66 * v * Math.abs(v) * spec.wheelRadius
    this.brakeTorque = BRAKE_CAPACITY * pedals.brake * Math.tanh(this.wheel / 0.12)
    const road = -(rolling + drag + this.brakeTorque)
    const carInertia = spec.mass * spec.wheelRadius ** 2 + 4 * J_WHEEL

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
    this.engine += (h * (this.engineTorque - this.clutchTorque)) / J_ENGINE

    if (this.state === 'running' && this.engine * RPM < STALL_RPM) {
      this.state = 'off'
      this.say(
        this.gear === 'N'
          ? 'The engine stopped.'
          : 'Stalled! The clutch came up too fast for the engine. Press the clutch and start again.',
      )
    }
    if (this.state === 'off' && Math.abs(this.engine) < 0.5) this.engine *= 0.98

    // Heat: the work done by slipping friction, slowly cooling.
    const brakePower = Math.abs(this.brakeTorque * this.wheel)
    this.brakeHeat = Math.min(1, Math.max(0, this.brakeHeat + h * (brakePower / 400000 - 0.08 * this.brakeHeat)))
    const slipPower = Math.abs(this.clutchTorque * (this.engine - this.input))
    this.clutchHeat = Math.min(1, Math.max(0, this.clutchHeat + h * (slipPower / 60000 - 0.1 * this.clutchHeat)))
  }
}
