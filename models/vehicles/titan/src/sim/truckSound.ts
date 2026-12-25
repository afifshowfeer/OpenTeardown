/**
 * What the Titan sounds like (TRUCK.md phase 10), worked out from the simulation with no audio code, so it can be tested.
 * `scene/truckSound.ts` plays it through Web Audio; `scene/truckWorklet.ts` runs the engine's voice.
 *
 * - **The engine** is the car's physical voice (aster-a1 `sim/engineVoice.ts`, imported: it takes any engine's figures)
 *   given the truck's: six cylinders firing 1-5-3-6-2-4, one every 120° of crank (still the straight six of task 12: the V6 it
 *   became, sim/crank.ts, is heard once its sound is chosen, task 13 phase 10), two manifolds into the turbine, the
 *   downpipe with the exhaust brake's flap, the big silencer box and the tailpipe; the intake through the compressor,
 *   intercooler and air cleaner; a diesel's knock in the block (`TITAN_ACOUSTICS`).
 * - **The engine brake:** the compression-release stages make each cylinder bark as its compressed air is let out (the
 *   voice's pulses at full strength with no fuel); the exhaust brake shuts a flap in the downpipe, which muffles the pipe and
 *   hisses past the flap (`exhaustBrake`).
 * - **The turbo:** a whine rising with boost, and a whoosh when the accelerator lifts with boost up (a `SoundEvents` dump).
 * - **Mechanisms**, from the parts' own events, gathered after every body step (`SoundEvents`, live and in a replay, which
 *   runs the same steps again): the gear grind from the collars' knocks, collars going in and out, the range and splitter's
 *   air, the dryer purging at each cut-out, the brake chambers' hiss as they let go, the spring brakes, the locks and the
 *   front drive going in and out, the clutch brake, ABS. The low air buzzer and the reversing beeper follow the state.
 * - **Tyres** on each surface with the truck's load: the car's ground sounds (aster-a1 `sim/sound.ts`) scaled, with its
 *   surface tables copied here (shared at the join, TRUCK.md phase 5).
 *
 * Nothing here allocates after construction.
 */

import type { ENGINE_ACOUSTICS, Tube } from '../../../aster-a1/src/sim/engineVoice.ts'
import { GEARBOX } from '../spec.ts'
import { ENGINE_RUNNING } from './engine.ts'
import { GearEvent } from './gearbox.ts'
import { AirEvent } from './air.ts'
import type { Truck } from './truck.ts'

/**
 * The Titan's engine for the voice (all *provisional*, from the usual layout of a big inline six; task 13 phase 10 takes the
 * V6's angles from sim/crank.ts `CYLINDERS`). Crank angle at which each cylinder fires, cylinders 1 to 6 in a 720° cycle, for
 * the order 1-5-3-6-2-4.
 */
export const FIRING_ORDER = [1, 5, 3, 6, 2, 4]
const firingAngles = () => {
  const a = new Array<number>(6)
  FIRING_ORDER.forEach((c, k) => (a[c - 1] = k * 120))
  return a
}

export const TITAN_ACOUSTICS: typeof ENGINE_ACOUSTICS = {
  cylinders: 6,
  firing: firingAngles(),
  exhaustOpen: 130,
  blowdown: 135,
  intakeOpen: 360,
  intakeLength: 230,
  /** Diesel exhaust is cooler than a petrol's at the same load; at full load about 700 K. */
  exhaustC: 520,
  intakeC: 343,
  /** Two manifolds, 1 to 3 and 4 to 6, meeting at the turbine in the middle, m. */
  runners: [0.72, 0.5, 0.3, 0.3, 0.5, 0.72],
  exhaust: [
    { name: 'turbine', length: 0.25, area: 1.6, lowpass: 0.45, gain: 0.93 },
    { name: 'downpipe', length: 0.6, area: 1, lowpass: 0.9, gain: 0.995 },
    { name: 'exhaust brake flap', length: 0.12, area: 1, lowpass: 0.9, gain: 0.995 },
    { name: 'pipe', length: 1.3, area: 1, lowpass: 0.9, gain: 0.995 },
    { name: 'silencer and aftertreatment', length: 1.0, area: 6, lowpass: 0.25, gain: 0.9 },
    { name: 'tailpipe', length: 0.9, area: 1.2, lowpass: 0.92, gain: 0.997 },
  ] as Tube[],
  intake: [
    { name: 'runner', length: 0.35, area: 1, lowpass: 0.9, gain: 0.99 },
    { name: 'manifold', length: 0.6, area: 4, lowpass: 0.7, gain: 0.92 },
    { name: 'intercooler pipe', length: 1.2, area: 1.5, lowpass: 0.85, gain: 0.98 },
    { name: 'compressor', length: 0.2, area: 1, lowpass: 0.4, gain: 0.85 },
    { name: 'air cleaner', length: 0.6, area: 12, lowpass: 0.35, gain: 0.8 },
    { name: 'intake', length: 0.5, area: 1.3, lowpass: 0.9, gain: 0.99 },
  ] as Tube[],
  closedEnd: 0.65,
  openEnd: -0.82,
  /** A diesel's block rings lower and harder (the knock of compression ignition). */
  block: [[620, 8], [1350, 10], [2600, 12]],
  /** A diesel is never throttled: its pulses at no load are stronger than a petrol's on a shut throttle. */
  idlePulse: 0.2,
  jitter: 0.07,
  deadPulse: 0.07,
  revsBase: 0.4,
  revsRef: 1600,
  intakeOffset: 0.6,
  trim: { exhaust: 1, intake: 0.6, block: 2 },
}

/** Firing frequency of a four-stroke six: three firings a crank turn, so rpm / 20 Hz. */
export const FIRINGS_PER_REV = 3

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** Surfaces (world/export/surface.json ids) the tyres squeal on; the rest crunch. A copy of the car's (shared at the join). */
export const HARD_SURFACES = new Set([1, 2, 3, 4, 10, 12])
/** The band of loose ground under a tyre, by surface, Hz (the car's, shared at the join); the truck's big tyres sit lower. */
export const CRUNCH_HZ: Record<number, number> = { 5: 2300, 14: 2000, 6: 950, 9: 750, 8: 3200, 11: 1700, 7: 380, 13: 500 }
const CRUNCH_HZ_DEFAULT = 1400
export const RATTLE: Record<number, number> = { 5: 1, 14: 1, 4: 0.35, 6: 0.25 }
const CRUNCH_LEVEL: Record<number, number> = { 8: 0.45, 9: 0.7, 11: 0.6, 7: 0.8 }

/** The truck's sound figures (*provisional*). */
export const TRUCK_SOUND = {
  /** Engine torque counted as full load, N·m (spec ENGINE: 2,300). */
  fullTorque: 2300,
  /** The voice's load while the compression-release brake barks, by stalk stage 1 and 2 (the exhaust brake alone: none). */
  barkLoad: [0, 0.55, 0.85],
  /** Turbo whine: its pitch from no boost to full (2.4 bar), Hz; its level at full boost and load. */
  whine: { low: 1900, high: 4600, level: 0.12, fullBoost: 2.4 },
  /** The whoosh: the accelerator lifted (from above `high` to under `low` within `within` s) with this much boost, bar. */
  dump: { high: 0.5, low: 0.15, within: 0.25, boost: 0.6 },
  /** Tyre squeal from this slip angle (rad) or slip ratio, full this much beyond; a big tyre's lower pitch, Hz. */
  squeal: { angle: 0.07, ratio: 0.12, range: 0.12, pitch: 560 },
  /** A wheel's load counted as its full share, N (an empty front wheel carries about 25 kN). */
  wheelLoad: 30000,
  /** Loose ground and gravel full at these speeds, road roar and wind, m/s. */
  crunchFull: 12,
  rattleFull: 10,
  roadFull: 30,
  windFull: 40,
  /** A brake chamber letting go: hiss per bar of the eight chambers' fall in a step. */
  releaseFloor: 0.02,
  /** The reversing beeper: on half of every second, Hz. */
  beeper: { hz: 1150, period: 1, on: 0.5 },
  /** The low air buzzer, Hz. */
  buzzer: 420,
}

/** What the sound engine sets each frame. */
export interface TruckMix {
  /** For the voice: revs, load, throttle, whether the cylinders fire (fuel or the compression-release bark). */
  rpm: number
  load: number
  throttle: number
  firing: boolean
  /** The exhaust brake's flap shut: 0 to 1 (the pipe muffled, a hiss past the flap). */
  exhaustBrake: number
  /** Turbo whine: level and pitch, Hz. */
  whine: number
  whineHz: number
  /** The low air buzzer and the reversing beeper (each sounding now: the beeper's on half included). */
  buzzer: boolean
  beeper: boolean
  /** ABS working on some wheel: its valves' chatter, 0 or 1. */
  abs: number
  /** Tyres: squeal and its pitch; loose ground and its band; gravel; road roar; wind. */
  squeal: number
  squealHz: number
  crunch: number
  crunchHz: number
  rattle: number
  road: number
  wind: number
  /** Road speed, m/s (gravel's loop rate). */
  speed: number
}

export const newTruckMix = (): TruckMix => ({
  rpm: 0, load: 0, throttle: 0, firing: false, exhaustBrake: 0, whine: 0, whineHz: TRUCK_SOUND.whine.low, buzzer: false,
  beeper: false, abs: 0, squeal: 0, squealHz: TRUCK_SOUND.squeal.pitch, crunch: 0, crunchHz: CRUNCH_HZ_DEFAULT, rattle: 0,
  road: 0, wind: 0, speed: 0,
})

/** The engine brake's stage now: 0 none, 1 the exhaust brake, 2 and 3 the compression-release stages, while it retards. */
export function brakeStage(t: Truck) {
  return t.engine.brakeTorque > 1 ? t.brakes.stalk : 0
}

/** Works out the frame's continuous sound from the truck as it stands. Allocates nothing. */
export function truckMix(t: Truck, out: TruckMix = newTruckMix()): TruckMix {
  const e = t.engine
  const running = e.mode === ENGINE_RUNNING
  const rpm = Math.max(0, e.rpm)
  const throttle = running ? clamp01(t.drive.throttle) : 0
  const stage = running ? brakeStage(t) : 0
  out.rpm = rpm
  out.throttle = throttle
  if (stage >= 2) {
    // The compression-release brake: no fuel, but each cylinder's compressed air let out with a bark.
    out.firing = true
    out.load = TRUCK_SOUND.barkLoad[stage - 1]
  } else {
    out.firing = running
    out.load = running ? clamp01(Math.max(throttle * 0.5, e.combustion / TRUCK_SOUND.fullTorque)) : 0
  }
  out.exhaustBrake = stage >= 1 ? clamp01(rpm / 1800) : 0
  const w = TRUCK_SOUND.whine
  const boost = clamp01(e.turbo.boost / w.fullBoost)
  out.whine = running ? w.level * boost * (0.4 + 0.6 * out.load) : 0
  out.whineHz = w.low + (w.high - w.low) * Math.sqrt(boost)
  out.buzzer = t.air.lowWarning && t.controls.key > 0
  const b = TRUCK_SOUND.beeper
  out.beeper = t.gearbox.gear < 0 && t.controls.key > 0 && t.time % b.period < b.on
  out.abs = t.brakes.absActive ? 1 : 0

  // The tyres: the car's rules over eight wheels, each heard as much as it is loaded.
  const ch = t.chassis
  const speed = Math.abs(t.speed)
  const sq = TRUCK_SOUND.squeal
  let squeal = 0, loose = 0, wheels = 0, looseLevel = 0, hz = 0, rattle = 0, share = 0
  for (let i = 0; i < 8; i++) {
    if (ch.load[i] <= 0) continue
    wheels++
    const s = clamp01(ch.load[i] / TRUCK_SOUND.wheelLoad)
    share += s
    const id = ch.surface[i].id
    if (HARD_SURFACES.has(id)) {
      const ty = ch.tyre[i]
      const over = Math.max((Math.abs(ty.alpha) - sq.angle) / sq.range, (Math.abs(ty.kappa) - sq.ratio) / sq.range)
      squeal = Math.max(squeal, clamp01(over) * s * clamp01((speed - 1) / 3))
    } else {
      loose++
      looseLevel += CRUNCH_LEVEL[id] ?? 1
      hz += CRUNCH_HZ[id] ?? CRUNCH_HZ_DEFAULT
    }
    rattle += RATTLE[id] ?? 0
  }
  // Heavier wheels press harder on loose ground: louder, and a little lower.
  const weight = wheels ? 0.6 + 0.4 * clamp01(share / wheels) : 0
  out.squeal = squeal
  out.squealHz = sq.pitch * (1 + 0.15 * squeal)
  out.crunch = wheels ? (looseLevel / wheels) * weight * clamp01(speed / TRUCK_SOUND.crunchFull) : 0
  if (loose) out.crunchHz = (hz / loose) * (1.1 - 0.25 * weight)
  out.rattle = wheels ? (rattle / wheels) * clamp01(speed / TRUCK_SOUND.rattleFull) : 0
  out.road = wheels ? (1 - loose / wheels) * clamp01(speed / TRUCK_SOUND.roadFull) : 0
  out.wind = clamp01(speed / TRUCK_SOUND.windFull) ** 2
  out.speed = speed
  return out
}

/**
 * The mechanisms' sounds since the last frame, gathered after every body step from the parts' events and states (live, and
 * in a replay, which runs the same steps). The sound engine plays them and calls `clear`; `reset` after a jump (a reset, a
 * replay's seek) so the jump itself makes no sound.
 */
/** The one-shot sounds' figures, in the order the physics worker packs them (TRUCK.md phase 5). */
export const SOUND_KEYS = [
  'grind', 'knocks', 'collarIn', 'collarOut', 'range', 'split', 'purge', 'springOn', 'springOff', 'locksIn', 'locksOut',
  'frontIn', 'frontOut', 'clutchBrake', 'release', 'dump',
] as const
/** Of those, the ones that are the strongest heard rather than a count or a sum. */
const STRONGEST = new Set<string>(['grind', 'dump'])

export class SoundEvents {
  /** The strongest gear grind (0 to 1) and how many knocks. */
  grind = 0
  knocks = 0
  collarIn = 0
  collarOut = 0
  range = 0
  split = 0
  /** The dryer purging (the governor cut out). */
  purge = 0
  springOn = 0
  springOff = 0
  locksIn = 0
  locksOut = 0
  frontIn = 0
  frontOut = 0
  clutchBrake = 0
  /** Bar the brake chambers let go (summed over the eight). */
  release = 0
  /** The turbo's whoosh: its strength 0 to 1 (0 none). */
  dump = 0
  private chambers = 0
  private spring = false
  private locks = 0
  private front = false
  private clutchBraking = false
  private highAt = -Infinity
  private dumped = true

  /** Forgets the last state (after a jump) without making a sound of it. */
  reset(t: Truck) {
    this.chambers = chamberSum(t)
    this.spring = t.brakes.springLamp
    this.locks = t.driveline.lockLamps
    this.front = t.driveline.frontIn
    this.clutchBraking = t.clutch.brakeTorque > 1
    this.highAt = -Infinity
    this.dumped = true
    this.clear()
  }

  clear() {
    this.grind = this.knocks = this.collarIn = this.collarOut = this.range = this.split = this.purge = 0
    this.springOn = this.springOff = this.locksIn = this.locksOut = this.frontIn = this.frontOut = this.clutchBrake = 0
    this.release = this.dump = 0
  }

  /** These figures into `out` from `at` (the worker's side). */
  pack(out: Float64Array, at: number) {
    for (let i = 0; i < SOUND_KEYS.length; i++) out[at + i] = this[SOUND_KEYS[i]]
  }

  /** Figures packed by `pack` added to these (the page's side: counts and sums added, the strongest kept). */
  addFrom(src: Float64Array, at: number) {
    for (let i = 0; i < SOUND_KEYS.length; i++) {
      const k = SOUND_KEYS[i]
      this[k] = STRONGEST.has(k) ? Math.max(this[k], src[at + i]) : this[k] + src[at + i]
    }
  }

  /** After a body step: what happened in it. */
  take(t: Truck) {
    const box = t.gearbox
    // The gearbox's event lasts one driveline sub-step: the truck gathers them a bit each.
    const ev = t.gearEvents
    if (ev & (1 << GearEvent.knock)) {
      this.knocks++
      this.grind = Math.max(this.grind, clamp01(0.35 + Math.abs(box.match) / (2 * GEARBOX.dog.grind)))
    }
    if (ev & (1 << GearEvent.collarIn)) this.collarIn++
    if (ev & (1 << GearEvent.collarOut)) this.collarOut++
    if (ev & (1 << GearEvent.rangeShifted)) this.range++
    if (ev & (1 << GearEvent.splitShifted)) this.split++
    if (t.air.event === AirEvent.cutOut) this.purge++
    const spring = t.brakes.springLamp
    if (spring !== this.spring) {
      if (spring) this.springOn++
      else this.springOff++
      this.spring = spring
    }
    const locks = t.driveline.lockLamps
    if (locks !== this.locks) {
      if (bits(locks) > bits(this.locks)) this.locksIn++
      else this.locksOut++
      this.locks = locks
    }
    const front = t.driveline.frontIn
    if (front !== this.front) {
      if (front) this.frontIn++
      else if (t.driveline.frontOut) this.frontOut++
      this.front = front
    }
    const braking = t.clutch.brakeTorque > 1
    if (braking && !this.clutchBraking) this.clutchBrake++
    this.clutchBraking = braking
    const c = chamberSum(t)
    if (c < this.chambers - 1e-6) this.release += this.chambers - c
    this.chambers = c
    const d = TRUCK_SOUND.dump, th = t.drive.throttle
    if (th > d.high) {
      this.highAt = t.time
      this.dumped = false
    } else if (!this.dumped && th < d.low) {
      this.dumped = true
      const boost = t.engine.turbo.boost
      if (t.time - this.highAt < d.within && boost > d.boost) this.dump = Math.max(this.dump, clamp01(boost / TRUCK_SOUND.whine.fullBoost))
    }
  }
}

function chamberSum(t: Truck) {
  let s = 0
  for (let i = 0; i < 8; i++) s += t.brakes.chamber(i)
  return s
}

function bits(m: number) {
  let n = 0
  for (; m; m &= m - 1) n++
  return n
}

/** What the listener hears of each engine source from where the camera is, and the distance's toll. */
export interface TruckListener {
  exhaust: number
  intake: number
  block: number
  gain: number
  cutoff: number
}

export const TRUCK_LISTENER = {
  /** Nothing is lost this close, m (the chase camera sits about 16 m off). */
  near: 16,
  /** In the cab: the engine under the floor through the insulation, the exhaust behind it. */
  cab: { exhaust: 0.35, intake: 0.45, block: 0.8, cutoff: 1500 },
  air: 18000,
  airRange: 60,
}

export const newTruckListener = (): TruckListener => ({ exhaust: 0.8, intake: 0.35, block: 0.55, gain: 1, cutoff: TRUCK_LISTENER.air })

/**
 * The mix for a listener in the cab, or `distance` m from the engine with `side` the cosine between the truck's left (where
 * the silencer and tailpipe are) and the direction to the listener.
 */
export function truckListener(cab: boolean, distance: number, side: number, out: TruckListener = newTruckListener()) {
  const L = TRUCK_LISTENER
  if (cab) {
    out.exhaust = L.cab.exhaust
    out.intake = L.cab.intake
    out.block = L.cab.block
    out.gain = 1
    out.cutoff = L.cab.cutoff
    return out
  }
  const s = clamp01((side + 1) / 2)
  out.exhaust = 0.55 + 0.45 * s
  out.intake = 0.3 + 0.2 * (1 - s)
  out.block = 0.45 + 0.3 * (1 - s)
  const d = Math.max(0.5, distance)
  out.gain = d <= L.near ? 1 : L.near / d
  out.cutoff = L.air / (1 + d / L.airRange)
  return out
}
