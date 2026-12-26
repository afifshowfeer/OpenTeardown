/**
 * The Titan's engine (TRUCK.md 2.2, 3.1): a 12.8 l turbo diesel V6 (crank.ts its layout) with electronic control, an
 * exhaust brake and a two-stage compression-release engine brake (the "Jake brake").
 *
 * Each step:
 * - **Torque asked for:** the accelerator through the pedal map, cut by the road speed limiter above 88 km/h; the idle
 *   governor (a PI controller holding 600 rpm) or the hand throttle (the same controller holding a chosen rpm) adds what
 *   holding its speed needs. The larger wins.
 * - **Torque given:** the lesser of that and the smoke limit (turbo.ts: what the air allows), times the high-speed
 *   governor, which fades the fuel from 1,900 rpm so that with no load the engine settles at 2,150 rpm (spec cutRpm).
 * - **Friction and pumping** against the crank, from spec ENGINE.friction.
 * - **Engine brake:** the stalk picks stage 0 (the exhaust brake's flap), 1 (plus compression release on one bank)
 *   or 2 (on both). It acts only with the accelerator off, the clutch up and the engine above 900 rpm (on again above
 *   950); then no fuel is injected and the stage's torque, growing with rpm, holds the crank back. The solenoids and the
 *   flap take about 0.03 s (a time constant) to act, so touching the accelerator or pressing the clutch cuts it within
 *   0.1 s and it comes back when they are let go.
 * - **Starter:** key held at start turns the crank (about 180 rpm); after 0.8 s the rail has pressure and it fires.
 * - **Stall** below 300 rpm. **Fuel** from the specific consumption map, plus what idling against friction burns.
 *
 * The crank's speed is integrated here with the clutch's torque (clutch.ts) taken from it; the driveline joins the rest.
 * Its angle (`crank`) follows it, one crank for the drawing, the readouts and the sound; nothing that is felt depends on it.
 * State lives in the truck's buffer (contracts.ts). No allocation in a step; the same inputs give the same results.
 */

import { ENGINE, ENGINE_BRAKE } from '../spec.ts'
import { CYCLE } from './crank.ts'
import { lookup, RPM } from './table.ts'
import { Turbo, smokeShare } from './turbo.ts'
import type { StateLayout, StateSlice } from './contracts.ts'

export const ENGINE_OFF = 0
export const ENGINE_CRANKING = 1
export const ENGINE_RUNNING = 2

/** Things that happen, one per step at most, for messages and sounds. */
export const EngineEvent = {
  none: 0,
  started: 1,
  stalled: 2,
  noStart: 3,
  switchedOff: 4,
  brakeOn: 5,
  brakeOff: 6,
} as const

/** Short messages in the car's style, by event. */
export const ENGINE_MESSAGES: Record<number, string> = {
  [EngineEvent.started]: 'Engine running.',
  [EngineEvent.stalled]: 'Stalled! The revs fell too low. Press the clutch, select neutral and start again.',
  [EngineEvent.noStart]: 'Hold the key at start until the engine fires (about a second).',
  [EngineEvent.switchedOff]: 'Engine switched off.',
}

export interface EngineInputs {
  /** Accelerator pedal, 0 to 1. */
  throttle: number
  /** Endurance brake stalk: 0 off, 1 stage 0 (exhaust brake), 2 stage 1, 3 stage 2. */
  stalk: number
  /** Key: 0 off, 1 on, 2 held at start. */
  key: number
  /** Hand throttle's rpm, 0 when off. */
  handThrottle: number
  /** The clutch's clamp, 0 (pressed) to 1 (up): the engine brake works only with it up. */
  clutchEngagement: number
  /** Road speed, km/h, for the speed limiter. */
  speedKmh: number
}

/** Full-load torque at the flywheel with full boost, N·m, before the governor: the published curve (spec torqueCurve). */
export function fullTorque(rpm: number) {
  return lookup(ENGINE.torqueCurve.rpm, ENGINE.torqueCurve.nm, rpm)
}

/** Friction and pumping at an rpm, N·m (positive, against the crank's turning). */
export function frictionTorque(rpm: number) {
  return lookup(ENGINE.friction.rpm, ENGINE.friction.nm, Math.abs(rpm))
}

/** What full fuel burns into torque (indicated), N·m: the flywheel's full-load torque plus the friction it overcame. */
export function indicatedTorque(rpm: number) {
  return fullTorque(rpm) + frictionTorque(rpm)
}

/**
 * Where the high-speed governor's fade ends, rpm: chosen so that with no load (fuel just covering friction) the engine
 * settles at spec cutRpm. Solved once from the curves: indicated(cut)·(end − cut)/(end − start) = friction(cut).
 */
export const GOVERNOR_END = (() => {
  const cut = ENGINE.cutRpm
  const k = frictionTorque(cut) / indicatedTorque(cut)
  return (cut - k * ENGINE.governorStart) / (1 - k)
})()

/** The high-speed governor's share of fuel at an rpm: 1 up to 1,900 rpm, falling to 0 at GOVERNOR_END. */
export function governor(rpm: number) {
  if (rpm <= ENGINE.governorStart) return 1
  return Math.max(0, (GOVERNOR_END - rpm) / (GOVERNOR_END - ENGINE.governorStart))
}

/** The engine brake's retarding torque for a stalk position (1 to 3) at an rpm, N·m (spec ENGINE_BRAKE). */
export function engineBrakeTorque(stalk: number, rpm: number) {
  if (stalk < 1) return 0
  const kw = ENGINE_BRAKE.stageKw[Math.min(3, Math.round(stalk)) - 1]
  const atOmega = ENGINE_BRAKE.atRpm / RPM
  return ((kw * 1000) / atOmega) * (Math.max(0, rpm - ENGINE_BRAKE.fromRpm) / (ENGINE_BRAKE.atRpm - ENGINE_BRAKE.fromRpm))
}

/** Specific fuel consumption, g/kWh, at an rpm and share of full torque (spec ENGINE.bsfc). */
export function bsfc(rpm: number, load: number) {
  const b = ENGINE.bsfc
  const x = (rpm - b.bestRpm) / 900
  const y = (load - b.bestLoad) / b.bestLoad
  return b.best + (b.worst - b.best) * Math.min(1, x * x + y * y)
}

const IDLE_FUEL = (ENGINE.bsfc.idleLph * 0.835) / 3600 // kg/s at idle

// State slots.
const OMEGA = 0
const MODE = 1
const CRANK_TIME = 2
const GOV_I = 3
const EB_TORQUE = 4
const EB_LATCH = 5
const FUEL_USED = 6
const COMBUSTION = 7
const FRICTION = 8
const NET = 9
const FUEL_RATE = 10
const EVENT = 11
const DEMAND = 12
const RUN_UP = 13
const CRANK = 14
const SIZE = 15

export class Engine {
  readonly turbo: Turbo
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SIZE)

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('engine', SIZE)
    this.turbo = new Turbo(layout)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
    this.turbo.bind(layout, buffer)
  }

  /** Crank speed, rad/s. */
  get omega() { return this.s[OMEGA] }
  set omega(w: number) { this.s[OMEGA] = w }
  get rpm() { return this.s[OMEGA] * RPM }
  /** The crank's angle in its four-stroke cycle, rad, 0 to 4π: 0 with cylinder 1 at the top of its firing stroke (crank.ts). */
  get crank() { return this.s[CRANK] }
  get mode() { return this.s[MODE] }
  get running() { return this.s[MODE] === ENGINE_RUNNING }
  /** Torque from burning fuel, N·m. */
  get combustion() { return this.s[COMBUSTION] }
  /** Friction and pumping, N·m (positive: against turning). */
  get friction() { return this.s[FRICTION] }
  /** The engine brake's retarding torque now, N·m (positive: against turning). */
  get brakeTorque() { return this.s[EB_TORQUE] }
  /** Whether the engine brake is allowed to act now (stalk on, accelerator off, clutch up, above 900 rpm). */
  get brakeActive() { return this.s[EB_LATCH] > 0 }
  /** Net torque on the crank before the clutch, N·m: combustion + starter − friction − engine brake. */
  get torque() { return this.s[NET] }
  /** Share of full fuel asked for (accelerator, governors), 0 to 1. */
  get demand() { return this.s[DEMAND] }
  /** Fuel burnt now, kg/s; in all, kg. */
  get fuelRate() { return this.s[FUEL_RATE] }
  get fuelUsed() { return this.s[FUEL_USED] }
  /** This step's event (EngineEvent), 0 when none. */
  get event() { return this.s[EVENT] }
  /** Power at the crank after friction and the engine brake, W (negative when braking). */
  get power() { return (this.s[COMBUSTION] - this.s[FRICTION] - this.s[EB_TORQUE]) * this.s[OMEGA] }

  /** Stopped, the turbo and the governor at rest: a new drive. */
  reset() {
    this.s.fill(0)
    this.turbo.boost = 0
  }

  /** Running at idle at once (a test's or a drive's start with the engine on). */
  startRunning() {
    this.s[MODE] = ENGINE_RUNNING
    this.s[OMEGA] = ENGINE.idleRpm / RPM
    this.s[GOV_I] = frictionTorque(ENGINE.idleRpm) / indicatedTorque(ENGINE.idleRpm)
  }

  /**
   * Works out this step's torques from the inputs and the crank's speed, and moves the boost, the governor and the
   * engine brake on by h. Returns the net torque on the crank before the clutch (also `torque`).
   */
  computeTorque(h: number, i: EngineInputs): number {
    const s = this.s
    const omega = s[OMEGA]
    const rpm = omega * RPM
    s[EVENT] = EngineEvent.none

    // Key and starter.
    let starter = 0
    if (s[MODE] === ENGINE_OFF) {
      if (i.key >= 2) {
        s[MODE] = ENGINE_CRANKING
        s[CRANK_TIME] = 0
      }
    } else if (i.key < 0.5) {
      s[MODE] = ENGINE_OFF
      s[EVENT] = EngineEvent.switchedOff
    }
    if (s[MODE] === ENGINE_CRANKING) {
      if (i.key < 2) {
        s[MODE] = ENGINE_OFF
        s[EVENT] = EngineEvent.noStart
      } else {
        s[CRANK_TIME] += h
        starter = ENGINE.starter.torque * Math.max(0, 1 - rpm / ENGINE.starter.freeRpm)
        if (s[CRANK_TIME] >= ENGINE.starter.railTime && rpm >= ENGINE.starter.fireRpm) {
          s[MODE] = ENGINE_RUNNING
          s[RUN_UP] = 1
          s[GOV_I] = frictionTorque(ENGINE.idleRpm) / indicatedTorque(ENGINE.idleRpm)
          s[EVENT] = EngineEvent.started
        }
      }
    }
    const running = s[MODE] === ENGINE_RUNNING

    // Engine brake: allowed with the stalk on, the accelerator off, the clutch up and the revs above 900 (on above 950).
    const wasLatched = s[EB_LATCH] > 0
    const allowed = running && i.stalk >= 1 && i.throttle <= ENGINE_BRAKE.throttleOff && i.clutchEngagement >= ENGINE_BRAKE.clutchUp
    const latched = allowed && (wasLatched ? rpm >= ENGINE_BRAKE.minRpm : rpm >= ENGINE_BRAKE.onRpm)
    s[EB_LATCH] = latched ? 1 : 0
    if (latched !== wasLatched && s[EVENT] === EngineEvent.none) s[EVENT] = latched ? EngineEvent.brakeOn : EngineEvent.brakeOff
    const ebTarget = latched ? engineBrakeTorque(i.stalk, rpm) : 0
    s[EB_TORQUE] += (ebTarget - s[EB_TORQUE]) * Math.min(1, h / ENGINE_BRAKE.switchTime)
    if (!running) s[EB_TORQUE] = 0

    // Fuel asked for: the driver (through the speed limiter) or the governor holding idle or the hand throttle.
    let demand = 0
    if (running && !latched) {
      const target = i.handThrottle > 0
        ? Math.min(ENGINE.handThrottle.max, Math.max(ENGINE.handThrottle.min, i.handThrottle))
        : ENGINE.idleRpm
      const err = target - rpm
      const { kp, ki } = ENGINE.idleGovernor
      // Anti-windup: while the air limits the fuel (turbo not yet spooled), asking for more does nothing, so the
      // integral does not grow; else it overshoots once the boost arrives.
      const smoke = smokeShare(this.turbo.boost, rpm)
      if (!(err > 0 && kp * err + s[GOV_I] >= smoke)) s[GOV_I] = Math.min(1, Math.max(0, s[GOV_I] + ki * err * h))
      const gov = Math.min(1, Math.max(0, kp * err + s[GOV_I]))
      const lim = ENGINE.speedLimiter
      const limit = Math.min(1, Math.max(0, (lim.limitKmh - i.speedKmh) / lim.fadeKmh))
      const driver = Math.pow(Math.min(1, Math.max(0, i.throttle)), ENGINE.pedalExponent) * limit
      demand = Math.max(driver, gov)
    }
    s[DEMAND] = demand

    // Fuel given: the smoke limit and the high-speed governor.
    const share = running && rpm > 0 ? Math.min(demand * governor(rpm), smokeShare(this.turbo.boost, rpm)) : 0
    const combustion = share * indicatedTorque(rpm)
    this.turbo.step(h, rpm, running ? demand * governor(rpm) : 0)

    const friction = frictionTorque(rpm) * Math.tanh(omega / 2)
    const brake = s[EB_TORQUE] * Math.tanh(omega / 2)
    s[COMBUSTION] = combustion
    s[FRICTION] = friction
    s[NET] = combustion + starter - friction - brake

    // Fuel: the specific consumption on the power delivered, plus what turning against friction at idle costs.
    if (combustion > 0) {
      const delivered = Math.max(0, (combustion - friction) * omega)
      s[FUEL_RATE] = IDLE_FUEL * Math.min(1, combustion / Math.max(1, friction)) * (rpm / ENGINE.idleRpm) +
        (delivered * bsfc(rpm, (combustion - friction) / fullTorque(rpm))) / 3.6e9
    } else s[FUEL_RATE] = 0
    s[FUEL_USED] += s[FUEL_RATE] * h
    return s[NET]
  }

  /**
   * Moves the crank by h: the net torque less the clutch's (and any other load on the crank, N·m), over the crank's
   * inertia plus `extraInertia` (the gearbox input when the clutch is locked and the caller solves them together).
   */
  integrate(h: number, clutchTorque: number, load = 0, extraInertia = 0) {
    const s = this.s
    s[OMEGA] += (h * (s[NET] - clutchTorque - load)) / (ENGINE.inertia + extraInertia)
    const angle = s[CRANK] + h * s[OMEGA]
    s[CRANK] = angle - CYCLE * Math.floor(angle / CYCLE)
    const rpm = s[OMEGA] * RPM
    // Just fired, it runs up from the starter's speed to idle: it stalls then only if it falls back below the firing speed.
    if (s[RUN_UP] > 0 && rpm >= ENGINE.stallRpm) s[RUN_UP] = 0
    if (s[MODE] === ENGINE_RUNNING && rpm < (s[RUN_UP] > 0 ? ENGINE.starter.fireRpm : ENGINE.stallRpm)) {
      s[RUN_UP] = 0
      s[MODE] = ENGINE_OFF
      s[EB_TORQUE] = 0
      s[EB_LATCH] = 0
      s[EVENT] = EngineEvent.stalled
    }
  }
}
