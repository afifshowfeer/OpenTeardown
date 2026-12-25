/**
 * The Titan's brakes (TRUCK.md 2.8, 3.6): air-over drum brakes on all eight wheels, ABS per wheel, spring brakes on
 * axles 3 and 4 with the hand valve, and the endurance brake stalk blended with the pedal.
 *
 * - **Foot valve:** two circuits, front axles from the front service tank, rear from the rear. It asks for a chamber
 *   pressure in proportion to the pedal (8.5 bar floored), never more than the circuit's tank holds.
 * - **Blending** (provisional): over the pedal's first 15 % the engine brake comes in stage by stage (exhaust brake, then
 *   three cylinders, then six, as the stalk would); the service brakes answer only the travel past it. When the engine
 *   brake cannot act (clutch down, accelerator touched, revs under 900, engine off) the service brakes answer the pedal
 *   from the start. The stalk's own setting is the least: the pedal only adds. Can be switched off (`blendEnabled`).
 * - **Chambers:** each wheel's pressure chases its demand with a lag (time constant 0.1 s: about 0.3 s to full). Filling
 *   one takes air from its circuit (air.ts `take`): its volume times the pressure it rises by; letting go vents it.
 * - **Torque:** in proportion to the chamber's pressure past the return springs' 0.3 bar (18 kN·m at 8 bar), times the
 *   drum's fade. Applied each driveline sub-step as friction (contracts `addFriction`), so it stops a wheel and holds it.
 * - **Drums:** the brake's work heats each drum (22.5 kJ/K); it cools towards the air, faster as it turns. Above 300 °C
 *   the friction fades, to 70 % at 500 °C.
 * - **ABS** per wheel, as the car's: above 20 % slip the modulator vents the chamber, then holds, then once the wheel has
 *   spun up (under 8 %) reapplies in pulses until it has caught the demand. It stands down below 1.5 m/s so the truck can
 *   stop. Can be switched off (`absEnabled`).
 * - **Spring brakes** on axles 3 and 4: a strong spring in each chamber puts the brake on; air from the parking circuit
 *   through the hand valve holds it off. Released (valve 0) the chambers fill to the parking tank's pressure; applied
 *   (valve 1) they vent. Between, the valve grades it (an emergency brake). The spring's torque grows as the chamber
 *   empties: none above 5.5 bar, all of it (9 kN·m) below 0.5. So when the parking circuit falls below 5.5 bar the
 *   spring brakes come on by themselves. Anti-compounding: on a drum the larger of service and spring force acts, not
 *   their sum.
 *
 * The chambers and ABS move once per body step (`step`); the torques act every driveline sub-step (`apply`). State lives
 * in the truck's buffer; no allocation in a step; the same inputs give the same results.
 */

import { BRAKES, CLUTCH, ENGINE_BRAKE, AIR, TYRE } from '../spec.ts'
import { WHEELS, addFriction, type StateLayout, type StateSlice, type WheelLoads } from './contracts.ts'
import { Circuit, type Air } from './air.ts'
import type { Engine } from './engine.ts'

/** ABS channel modes, as the car's. */
export const AbsMode = { off: 0, hold: 1, release: 2, reapply: 3 } as const
export const ABS_MODE_NAMES = ['off', 'hold', 'release', 'reapply'] as const

export const BrakeEvent = {
  none: 0,
  /** ABS acted on some wheel, the first time in a stop. */
  absOn: 1,
  /** The spring brakes came on (the lamp), or went off. */
  springOn: 2,
  springOff: 3,
  /** The spring brakes came on by themselves: the parking circuit fell below 5.5 bar with the valve released. */
  springLowAir: 4,
  /** A drum passed 300 °C: the brakes fade. */
  fade: 5,
} as const

export const BRAKE_MESSAGES: Record<number, string> = {
  [BrakeEvent.springLowAir]: 'The spring brakes are coming on: too little air to hold them off. Stop and let the tanks fill.',
  [BrakeEvent.fade]: 'The brakes are hot and fading. Use the engine brake and a lower gear on long descents.',
}

/** What the brakes are given each body step: the driver's controls and whether the engine brake could act now. */
export interface BrakeInputs {
  /** Brake pedal, 0 up to 1 floored. */
  pedal: number
  /** Spring brake hand valve: 0 released, 1 applied (graded between). */
  park: number
  /** The driver's endurance brake stalk: 0 off, 1 stage 0, 2 stage 1, 3 stage 2. */
  stalk: number
  /** The engine brake could act now (`retarderReady`). */
  retarderReady: boolean
}

/** Service brake torque for a chamber pressure, N·m (before fade). */
export function brakeTorqueAt(bar: number) {
  return (BRAKES.torqueAt8Bar * Math.max(0, bar - BRAKES.pushout)) / (BRAKES.fullBar - BRAKES.pushout)
}

/** The drums' friction share at a temperature, °C. */
export function drumFade(celsius: number) {
  if (celsius <= BRAKES.fadeStart) return 1
  const x = Math.min(1, (celsius - BRAKES.fadeStart) / (BRAKES.fadeEnd - BRAKES.fadeStart))
  return 1 - (1 - BRAKES.fadeMin) * x
}

/** The spring brake's share of its torque at a spring chamber pressure, bar: 1 below springFullBar, 0 above releaseBar. */
export function springShare(bar: number) {
  const x = (BRAKES.releaseBar - bar) / (BRAKES.releaseBar - BRAKES.springFullBar)
  return x < 0 ? 0 : x > 1 ? 1 : x
}

/** Where the shoes touch the drum, bar at the chamber; and a chamber's rod stroke at a pressure, m (*provisional*: 14 mm to take
 *  up the slack, then 10 mm of give in the shoes, drum and lever by 8 bar). */
export const TOUCH_BAR = 0.4
export function rodStroke(bar: number) {
  return 0.014 * Math.min(1, Math.max(0, bar) / TOUCH_BAR) + 0.01 * Math.min(1, Math.max(0, bar - TOUCH_BAR) / 7.6)
}

/** The engine brake stage the pedal's first travel calls for (as a stalk position, 0 to 3). */
export function pedalStage(pedal: number) {
  if (pedal <= 0.02) return 0
  return Math.min(3, 1 + Math.floor((3 * pedal) / BRAKES.blendPedal))
}

/** Whether the engine brake could act now: running, the accelerator off, the clutch up, the revs high enough. */
export function retarderReady(engine: Engine, throttle: number, clutchEngagement: number) {
  if (!engine.running || throttle > ENGINE_BRAKE.throttleOff || clutchEngagement < ENGINE_BRAKE.clutchUp) return false
  return engine.rpm >= (engine.brakeActive ? ENGINE_BRAKE.minRpm : ENGINE_BRAKE.onRpm)
}

// State slots.
const CH = 0 // 8 service chamber pressures, bar
const MODE = 8 // 8 ABS modes
const DRUM = 16 // 8 drum temperatures, °C
const CAP = 24 // 8 brake torque capacities this step, N·m
const SLIP = 32 // 8 slips ABS saw, (v − ωr)/v
const SPRING = 40 // 4 spring chamber pressures (wheels 4 to 7), bar
const STALK = 44 // the stalk position the engine is given (blended)
const SERVICE = 45 // the pedal's share the service brakes answer
const DEMAND = 46 // 2: the foot valve's pressure, front and rear circuits, bar
const EVENT = 48
const FADE_LATCH = 49
const SPRING_LAMP = 50
const ABS_ON = 51 // setting: ABS enabled
const BLEND_ON = 52 // setting: blending enabled
const ABS_CYCLES = 53
const HEAT = 54 // J into the drums so far
const ABS_SAID = 55 // ABS reported in this stop
const SIZE = 56

const R = TYRE.rollingRadius
const AMBIENT = CLUTCH.ambientC
const REAR = 4 // first wheel of axle 3

export class Brakes {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SIZE)
  private ev = 0

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('brakes', SIZE)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  /**
   * A new drive: drums cold, service chambers empty, ABS and blending on. Parked (the default): spring chambers empty, the
   * brakes on. Not parked: the spring chambers at `springBar` (the parking tank's pressure: held off when it is full).
   */
  reset(parked = true, springBar: number = AIR.cutOut) {
    const s = this.s
    s.fill(0)
    for (let i = 0; i < WHEELS; i++) s[DRUM + i] = AMBIENT
    for (let j = 0; j < 4; j++) s[SPRING + j] = parked ? 0 : springBar
    s[ABS_ON] = 1
    s[BLEND_ON] = 1
    s[SPRING_LAMP] = parked || springShare(springBar) > 0 ? 1 : 0
  }

  // ---- Settings and readouts -----------------------------------------------------------------------------------------

  get absEnabled() { return this.s[ABS_ON] > 0 }
  set absEnabled(on: boolean) { this.s[ABS_ON] = on ? 1 : 0 }
  get blendEnabled() { return this.s[BLEND_ON] > 0 }
  set blendEnabled(on: boolean) { this.s[BLEND_ON] = on ? 1 : 0 }

  /** Service chamber pressure at wheel i, bar. */
  chamber(i: number) { return this.s[CH + i] }
  /** Spring chamber pressure at wheel i (axles 3 and 4 only; 0 elsewhere), bar. */
  springChamber(i: number) { return i >= REAR ? this.s[SPRING + i - REAR] : 0 }
  /** How far wheel i's spring brake has come out, 0 (held off by its air) to 1 (its spring's full push). */
  springOut(i: number) { return i >= REAR ? springShare(this.s[SPRING + i - REAR]) : 0 }
  /** How far wheel i's chamber has pushed its rod, m: by its service air or its spring, whichever pushes harder. */
  stroke(i: number) { return Math.max(rodStroke(this.s[CH + i]), this.springOut(i) * rodStroke(8)) }
  drumTemp(i: number) { return this.s[DRUM + i] }
  setDrumTemp(i: number, c: number) { this.s[DRUM + i] = c }
  /** Brake torque capacity at wheel i this step, N·m (service or spring, faded). */
  capacity(i: number) { return this.s[CAP + i] }
  /** The spring brake's torque at wheel i before fade, N·m. */
  springTorque(i: number) { return i >= REAR ? BRAKES.springTorque * springShare(this.s[SPRING + i - REAR]) : 0 }
  absMode(i: number) { return this.s[MODE + i] }
  /** Slip ABS saw at wheel i, (v − ω·r) / v. */
  slip(i: number) { return this.s[SLIP + i] }
  get absActive() {
    for (let i = 0; i < WHEELS; i++) if (this.s[MODE + i] !== AbsMode.off) return true
    return false
  }
  /** Times ABS let a chamber go so far. */
  get absCycles() { return this.s[ABS_CYCLES] }
  /** The stalk position to give the engine: the driver's, or more from the pedal's first travel. */
  get stalk() { return this.s[STALK] }
  /** The share of full demand the service brakes answer (after blending). */
  get service() { return this.s[SERVICE] }
  /** The foot valve's pressure for the front (0) or rear (1) circuit, bar. */
  demand(circuit: number) { return this.s[DEMAND + circuit] }
  /** The spring brake lamp: any spring brake has torque. */
  get springLamp() { return this.s[SPRING_LAMP] > 0 }
  /** Heat put into the drums so far, J. */
  get heat() { return this.s[HEAT] }
  get event() { return this.s[EVENT] }

  /**
   * One body step of h: blending, the foot valve, ABS and the service chambers, the spring chambers, and each wheel's
   * torque capacity for the coming sub-steps. `omega`: each wheel's spin, rad/s; `ground`: the ground's speed under each
   * wheel along it, m/s (the chassis's, or the bench's).
   */
  step(h: number, i: BrakeInputs, air: Air, omega: Float64Array, ground: Float64Array) {
    const s = this.s
    this.ev = BrakeEvent.none

    // Blending and the foot valve.
    const pedal = Math.min(1, Math.max(0, i.pedal))
    const blend = s[BLEND_ON] > 0
    s[STALK] = Math.max(i.stalk, blend ? pedalStage(pedal) : 0)
    const service = blend && i.retarderReady ? Math.max(0, (pedal - BRAKES.blendPedal) / (1 - BRAKES.blendPedal)) : pedal
    s[SERVICE] = service
    const pf = air.pressure(Circuit.serviceFront), pr = air.pressure(Circuit.serviceRear)
    s[DEMAND] = Math.min(service * BRAKES.valveFull, pf)
    s[DEMAND + 1] = Math.min(service * BRAKES.valveFull, pr)

    // Service chambers, through each wheel's ABS modulator.
    const abs = BRAKES.abs
    const absOn = s[ABS_ON] > 0
    const lag = Math.min(1, h / BRAKES.lag)
    const vent = Math.min(1, h / abs.releaseTau)
    let anyAbs = false
    let braking = false
    for (let w = 0; w < WHEELS; w++) {
      const circuit = w < REAR ? Circuit.serviceFront : Circuit.serviceRear
      const tank = circuit === Circuit.serviceFront ? pf : pr
      const target = s[DEMAND + (w < REAR ? 0 : 1)]
      if (target > BRAKES.pushout) braking = true
      const v = ground[w]
      const speed = Math.abs(v)
      const slip = speed > 0.1 ? (speed - Math.sign(v) * omega[w] * R) / speed : 0
      s[SLIP + w] = slip
      let mode = s[MODE + w]
      const p0 = s[CH + w]
      if (!absOn || speed < abs.minSpeed || target < BRAKES.pushout) mode = AbsMode.off
      else if (slip > abs.slipRelease) {
        if (mode !== AbsMode.release) s[ABS_CYCLES]++
        mode = AbsMode.release
      } else if (mode === AbsMode.release) mode = AbsMode.hold
      else if (mode === AbsMode.hold && slip < abs.slipReapply) mode = AbsMode.reapply
      else if (mode === AbsMode.reapply && p0 >= target - 0.5) mode = AbsMode.off
      s[MODE + w] = mode
      if (mode !== AbsMode.off) anyAbs = true

      let p = p0
      if (mode === AbsMode.release) p -= p * vent
      else if (mode === AbsMode.reapply) p += target > p ? Math.min((target - p) * lag, abs.reapplyRate * h) : (target - p) * lag
      else if (mode === AbsMode.hold) { if (target < p) p += (target - p) * lag } // easing off always lets air go
      else p += (target - p) * lag
      if (p > p0) {
        if (p > tank) p = Math.max(p0, tank)
        p = p0 + air.take(circuit, AIR.use.serviceChamber, p - p0) / AIR.use.serviceChamber
      }
      s[CH + w] = p
    }
    if (anyAbs && !s[ABS_SAID]) {
      s[ABS_SAID] = 1
      this.raise(BrakeEvent.absOn)
    } else if (!braking) s[ABS_SAID] = 0

    // Spring chambers: filled from the parking circuit through the hand valve, or vented.
    const park = Math.min(1, Math.max(0, i.park))
    const pp = air.pressure(Circuit.parking)
    const want = (1 - park) * pp
    const fill = Math.min(1, h / BRAKES.springFillTau), drain = Math.min(1, h / BRAKES.springVentTau)
    let springOn = false
    for (let j = 0; j < 4; j++) {
      const p0 = s[SPRING + j]
      let p = p0 + (want - p0) * (want > p0 ? fill : drain)
      if (p > p0) {
        if (p > pp) p = Math.max(p0, pp)
        p = p0 + air.take(Circuit.parking, AIR.use.springChamber, p - p0) / AIR.use.springChamber
      }
      s[SPRING + j] = p
      if (springShare(p) > 0) springOn = true
    }
    if (springOn !== s[SPRING_LAMP] > 0) {
      s[SPRING_LAMP] = springOn ? 1 : 0
      this.raise(springOn ? (park < 0.5 ? BrakeEvent.springLowAir : BrakeEvent.springOn) : BrakeEvent.springOff)
    }

    // Each wheel's capacity: the larger of service and spring force (anti-compounding), faded by its drum's heat.
    let hot = false
    for (let w = 0; w < WHEELS; w++) {
      let t = brakeTorqueAt(s[CH + w])
      if (w >= REAR) t = Math.max(t, BRAKES.springTorque * springShare(s[SPRING + w - REAR]))
      s[CAP + w] = t * drumFade(s[DRUM + w])
      if (s[DRUM + w] > BRAKES.fadeStart) hot = true
    }
    if (hot && !s[FADE_LATCH]) {
      s[FADE_LATCH] = 1
      this.raise(BrakeEvent.fade)
    } else if (!hot) {
      let cool = true
      for (let w = 0; w < WHEELS; w++) if (s[DRUM + w] > BRAKES.fadeStart - 50) cool = false
      if (cool) s[FADE_LATCH] = 0
    }
    s[EVENT] = this.ev
  }

  /**
   * Wheel w's brake for one driveline sub-step of h: its friction into `loads` (implicit: it stops and holds the wheel),
   * and its drum's heat and cooling. `omega`: the wheel's spin at the sub-step's start, rad/s.
   */
  apply(loads: WheelLoads, w: number, omega: number, h: number) {
    const s = this.s
    const cap = s[CAP + w]
    if (cap > 0) addFriction(loads, w, cap, omega)
    const power = cap * Math.abs(omega)
    s[HEAT] += power * h
    const cooling = BRAKES.cooling + BRAKES.coolingPerSpeed * Math.abs(omega) * R
    s[DRUM + w] += h * (power / BRAKES.heatCapacity - cooling * (s[DRUM + w] - AMBIENT))
  }

  private raise(e: number) {
    if (this.ev === BrakeEvent.none || e === BrakeEvent.springLowAir || e === BrakeEvent.fade) this.ev = e
  }
}
