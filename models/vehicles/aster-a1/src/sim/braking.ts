/**
 * A small real-time model of the brakes, from the pedal to the road.
 *
 * Pedal travel sets the master cylinder pressure. Each axle's pressure follows it through the ABS
 * module, which can hold or release it to stop a wheel locking. The pressure clamps the pads and
 * shoes, giving a brake torque; the tyre's grip depends on how much the wheel is slipping against
 * the road. Front and rear are one wheel speed each: braking in a straight line, left and right
 * behave alike. All values are SI (Pa, N, N·m, m, rad/s) and illustrative: the car is fictional.
 */

import { tyreGrip } from '@openteardown/drive/sim/tyre.ts'

export type Axle = 'front' | 'rear'
/** What an ABS channel is doing: following the pedal, holding pressure, or letting it out. */
export type AbsMode = 'off' | 'hold' | 'release' | 'reapply'

export const BAR = 1e5
/** Master cylinder pressure from which the brake counts as pressed, Pa. */
const PRESSED = 0.2 * BAR
const G = 9.81

export const BRAKE_SPEC = {
  mass: 1150,
  wheelRadius: 0.31,
  wheelbase: 2.55,
  cgHeight: 0.55,
  /** Share of the car's weight on the front wheels at rest. */
  frontShare: 0.62,
  /** Both wheels of the axle with their brakes and, at the front, the drive shafts. */
  inertia: { front: 2.2, rear: 1.6 } as Record<Axle, number>,
  /** Pad travel at the pedal over pushrod travel. */
  pedalRatio: 4.1,
  /** Servo output force over the force the pushrod brings to it. */
  servoRatio: 5,
  /** Pedal travel (0 to 1) before the master cylinder's seals close the reservoir ports. */
  freePlay: 0.08,
  /** Pedal travel by which the pads and shoes have reached the disc and drum. */
  takeUp: 0.3,
  /** Pressure that just closes the running clearance. */
  contactPressure: 3 * BAR,
  maxPressure: 120 * BAR,
  masterBore: 0.0222,
  caliperBore: 0.054,
  wheelCylinderBore: 0.019,
  padFriction: 0.4,
  /** Radius at which the pads rub the disc. */
  discRadius: 0.11,
  drumRadius: 0.1,
  /** Leading and trailing shoes: the leading shoe is dragged into the drum, so friction helps it. */
  shoeFactor: 2,
  /** Above this, rear pressure rises only a quarter as fast, so the rear wheels never lock first. */
  rearKnee: 30 * BAR,
  rearSlope: 0.25,
  /** Peak tyre grip; a locked tyre grips about two thirds as well. */
  grip: 1,
  /** ABS lets pressure out above this slip and builds it again below the lower figure. */
  slipRelease: 0.2,
  slipReapply: 0.08,
  /** ABS stands down below this speed, so the car can come to rest. */
  absMinSpeed: 1.5,
  maxDriveTorque: 1600,
  /** Brake parts: J per kelvin for the axle's two discs or two drums. */
  heatCapacity: { front: 4600, rear: 3700 } as Record<Axle, number>,
}

export type BrakeSpec = typeof BRAKE_SPEC

const area = (bore: number) => (Math.PI * bore * bore) / 4
const STEP = 1 / 4000
const AXLES: Axle[] = ['front', 'rear']
/** How long the body takes to pitch as the braking changes, s: it does not jump. */
const PITCH = 0.05

/** Tyre grip against slip: the tyre model's curve (shared at the join, packages/drive/src/sim/tyre.ts). */
export { tyreGrip }

/** Master cylinder pressure for a pedal position, in Pa. */
export function masterPressure(pedal: number, spec: BrakeSpec = BRAKE_SPEC) {
  const p = Math.min(1, Math.max(0, pedal))
  if (p <= spec.freePlay) return 0
  if (p <= spec.takeUp) return (spec.contactPressure * (p - spec.freePlay)) / (spec.takeUp - spec.freePlay)
  const firm = (p - spec.takeUp) / (1 - spec.takeUp)
  return spec.contactPressure + (spec.maxPressure - spec.contactPressure) * firm ** 1.6
}

/** The rear brakes' share of the pressure, limited by the proportioning built into the ABS unit. */
export function rearPressure(pressure: number, spec: BrakeSpec = BRAKE_SPEC) {
  return pressure <= spec.rearKnee ? pressure : spec.rearKnee + (pressure - spec.rearKnee) * spec.rearSlope
}

/** How far the running clearance has closed, 0 to 1. */
export function contact(pressure: number, spec: BrakeSpec = BRAKE_SPEC) {
  return Math.min(1, Math.max(0, pressure / spec.contactPressure))
}

/** Force from the pedal: what the foot gives, what the servo adds and what reaches the master cylinder. */
export function pedalForces(pedal: number, spec: BrakeSpec = BRAKE_SPEC) {
  const master = masterPressure(pedal, spec) * area(spec.masterBore)
  const pushrod = master / spec.servoRatio
  const spring = 25 * Math.min(1, pedal / spec.takeUp) // the pedal's return spring
  return { foot: pushrod / spec.pedalRatio + spring, servo: master - pushrod, master }
}

/** Clamping force of one front caliper's piston, and brake torque per wheel, at a pressure. */
export function frontBrake(pressure: number, spec: BrakeSpec = BRAKE_SPEC) {
  const clamp = Math.max(0, pressure - spec.contactPressure) * area(spec.caliperBore)
  return { clamp, torque: 2 * spec.padFriction * clamp * spec.discRadius }
}

export function rearBrake(pressure: number, spec: BrakeSpec = BRAKE_SPEC) {
  const clamp = Math.max(0, pressure - spec.contactPressure) * area(spec.wheelCylinderBore)
  return { clamp, torque: spec.shoeFactor * clamp * spec.drumRadius }
}

/** How brightly a disc or drum glows at a heat above the air, 0 to 1: from 250 K, fully at 600 K. */
export const discGlow = (heat: number) => Math.min(1, Math.max(0, (heat - 250) / 350))

/** Volume pushed down a pipe as a share of what one wheel takes at full pressure: most goes into
 * closing the clearance, the rest into the hoses swelling and the pads compressing. */
export function displaced(pressure: number, spec: BrakeSpec = BRAKE_SPEC) {
  return 0.6 * contact(pressure, spec) + 0.4 * Math.max(0, pressure / spec.maxPressure) ** 0.7
}

interface AxleState {
  /** Wheel speed, rad/s. */
  omega: number
  /** Pressure at this axle's brakes, Pa. */
  pressure: number
  abs: AbsMode
  /** Seconds since ABS last acted on this axle. */
  absQuiet: number
  slip: number
  /** Brake torque on the axle's two wheels together. */
  torque: number
  /** Brake temperature above the air, K. */
  heat: number
}

export interface BrakeInputs {
  /** 0 = up, 1 = floored. */
  pedal: number
  abs: boolean
  /** Speed the driver holds when off the brake, m/s; 0 lets the car coast to a stop. */
  cruise: number
}

export class BrakeSystem {
  spec: BrakeSpec
  /** Car speed, m/s. */
  speed = 0
  master = 0
  axles: Record<Axle, AxleState>
  /** Deceleration, m/s², positive when slowing. */
  decel = 0
  /** Distance and starting speed of the stop in progress or just finished. */
  stop: { from: number; distance: number; done: boolean } | null = null
  absCycles = 0

  constructor(spec: BrakeSpec = BRAKE_SPEC, speed = 0) {
    this.spec = spec
    const axle = (): AxleState => ({ omega: 0, pressure: 0, abs: 'off', absQuiet: 1, slip: 0, torque: 0, heat: 0 })
    this.axles = { front: axle(), rear: axle() }
    this.setSpeed(speed)
  }

  setSpeed(speed: number) {
    this.speed = speed
    for (const axle of Object.values(this.axles)) axle.omega = speed / this.spec.wheelRadius
  }

  update(dt: number, input: BrakeInputs) {
    const steps = Math.max(1, Math.ceil(dt / STEP))
    for (let i = 0; i < steps; i++) this.step(dt / steps, input)
  }

  /**
   * The brakes of a car that somebody else moves (the Engine view's, drivetrain.ts): pedal, pressures, ABS, wheels and heat go
   * on by `dt` at that car's `speed` (m/s, either way). Gives back how hard the tyres slow it, m/s².
   */
  slow(dt: number, speed: number, pedal: number) {
    this.speed = Math.abs(speed)
    const slowing = this.wheels(dt, pedal, true, 0) / this.spec.mass
    this.decel += (slowing - this.decel) * Math.min(1, dt / PITCH)
    return slowing
  }

  /** What holds the car once it stands, N·m at the wheels: the brakes' friction, or the tyres' grip where that is less. */
  get holding() {
    const { mass, grip, frontShare, wheelRadius } = this.spec
    const most = mass * G * grip * wheelRadius
    return Math.min(this.axles.front.torque, most * frontShare) + Math.min(this.axles.rear.torque, most * (1 - frontShare))
  }

  /** One step of pedal, pressures, ABS, wheels and heat at the car's speed now; the force with which the tyres slow the car, N. */
  private wheels(dt: number, pedal: number, abs: boolean, cruise: number) {
    const s = this.spec
    const r = s.wheelRadius
    this.master = masterPressure(pedal, s)

    // Weight moves forward as the car slows, loading the front tyres.
    const transfer = (s.mass * this.decel * s.cgHeight) / s.wheelbase
    // Off the brake, the engine holds the chosen speed through the front wheels.
    const drive = this.master <= PRESSED && cruise > this.speed
      ? Math.min(s.maxDriveTorque, 900 * (cruise - this.speed) + 150)
      : 0

    let force = 0
    for (const name of AXLES) {
      const axle = this.axles[name]
      const load = name === 'front'
        ? Math.max(0, s.mass * G * s.frontShare + transfer)
        : Math.max(0, s.mass * G * (1 - s.frontShare) - transfer)
      const target = name === 'front' ? this.master : rearPressure(this.master, s)
      // Positive when the wheel turns slower than the road goes by (braking), negative when driving.
      const rim = axle.omega * r
      axle.slip = Math.max(-1, Math.min(1, (this.speed - rim) / Math.max(this.speed, rim, 2)))
      this.antiLock(axle, target, dt, abs)

      const brake = name === 'front' ? frontBrake(axle.pressure, s) : rearBrake(axle.pressure, s)
      axle.torque = 2 * brake.torque
      // The tyre pushes back against the car when the wheel turns slower than the road goes by.
      const grip = tyreGrip(axle.slip, s.grip) * load
      force += grip
      // Friction opposes turning; near standstill it holds the wheel rather than reversing it.
      const friction = axle.torque * Math.min(1, axle.omega / 0.3)
      const torque = grip * r - friction + (name === 'front' ? drive : 0)
      axle.omega = Math.max(0, axle.omega + (torque / s.inertia[name]) * dt)
      axle.heat += (friction * axle.omega * dt) / s.heatCapacity[name]
      axle.heat -= axle.heat * dt * (0.006 + 0.0006 * this.speed) // air cooling, better when moving
    }
    return force
  }

  private step(dt: number, input: BrakeInputs) {
    const s = this.spec
    const force = this.wheels(dt, input.pedal, input.abs, input.cruise)
    const drag = this.speed > 0 ? 0.5 * 1.2 * 0.65 * this.speed ** 2 + 0.012 * s.mass * G : 0
    const accel = (-force - drag) / s.mass
    this.decel += (-accel - this.decel) * Math.min(1, dt / PITCH)
    this.speed = Math.max(0, this.speed + accel * dt)

    // Track the stop: it starts when the brake bites and ends when the car is at rest.
    const braking = this.master > PRESSED
    if (braking && this.speed > 0.3 && (!this.stop || this.stop.done)) this.stop = { from: this.speed, distance: 0, done: false }
    if (this.stop && !this.stop.done) {
      this.stop.distance += this.speed * dt
      if (this.speed < 0.05) this.stop.done = true
      else if (!braking) this.stop = null
    }
  }

  /**
   * One ABS channel. Above the release slip it opens the outlet valve and lets pressure out into the
   * accumulator; then holds; once the wheel has spun back up it builds pressure again in steps.
   * Without ABS (or at walking pace) the pressure simply follows the master cylinder.
   */
  private antiLock(axle: AxleState, target: number, dt: number, enabled: boolean) {
    const s = this.spec
    const follow = (rate: number) => {
      const step = (target - axle.pressure) * Math.min(1, dt / 0.03)
      axle.pressure += target > axle.pressure ? Math.min(step, rate * dt) : step
    }
    axle.absQuiet += dt
    if (!enabled || this.speed < s.absMinSpeed || target < s.contactPressure) {
      axle.abs = 'off'
      follow(Infinity)
      return
    }
    if (axle.slip > s.slipRelease) {
      if (axle.abs !== 'release') this.absCycles++
      axle.abs = 'release'
    } else if (axle.abs === 'release') {
      axle.abs = 'hold'
    } else if (axle.abs === 'hold' && axle.slip < s.slipReapply) {
      axle.abs = 'reapply'
    } else if (axle.abs === 'reapply' && axle.pressure >= target - 0.5 * BAR) {
      axle.abs = 'off'
    }
    if (axle.abs !== 'off') axle.absQuiet = 0
    if (axle.abs === 'release') axle.pressure -= axle.pressure * Math.min(1, dt / 0.015)
    else if (axle.abs === 'reapply') follow(500 * BAR) // the inlet valve opens in short pulses
    else if (axle.abs === 'off') follow(Infinity)
    else if (target < axle.pressure) follow(Infinity) // easing off the pedal always lets pressure go
  }
}
