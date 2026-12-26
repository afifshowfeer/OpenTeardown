/**
 * What the Titan sounds like (TRUCK.md phase 10; its V6 and its placing, TRUCK_REVAMP.md 4.8 and phase 10), worked out from the
 * simulation with no audio code, so it can be tested. `scene/truckSound.ts` plays it through Web Audio; `scene/truckWorklet.ts`
 * runs the engine's voice (`truckVoice.ts`).
 *
 * - **The engine** is the V6's own voice, in six parts, told each frame what the engine does: revs, what burning gives, boost,
 *   the engine brake's stage, the gearbox's input shaft, the starter. The sound is the one the user picked from the listening
 *   test (docs/sound): D, with their own turns of its sliders (`CHOSEN_MIX`).
 * - **Where it is heard from** (`truckListener`): each part has its level and its side outside and in the cab (`HEARD`), and
 *   turns with the camera: the exhaust is on the truck's left, so from in front it is on the right.
 * - **Mechanisms**, from the parts' own events, gathered after every body step (`SoundEvents`, live and in a replay, which
 *   runs the same steps again): the gear grind from the collars' knocks, collars going in and out, the range and splitter's
 *   air, the dryer purging at each cut-out, the brake chambers' hiss as they let go, the spring brakes, the locks and the
 *   front drive going in and out, the driveline taking up its slack, the clutch brake, ABS, the turbo's flutter. The low air
 *   buzzer, the reversing beeper and the indicators' relay follow the state.
 * - **Tyres** on each surface with the truck's load: the car's ground sounds (aster-a1 `sim/sound.ts`) scaled, with its
 *   surface tables copied here (shared at the join, TRUCK.md phase 5).
 *
 * Nothing here allocates after construction.
 */

import { GEARBOX } from '../spec.ts'
import { ENGINE_CRANKING, ENGINE_RUNNING } from './engine.ts'
import { GearEvent } from './gearbox.ts'
import { AirEvent } from './air.ts'
import { BODY_STEP } from './contracts.ts'
import { Prop } from './driveline.ts'
import { FLASH, LAMP } from './lamps.ts'
import { RPM } from './table.ts'
import type { Truck } from './truck.ts'
import { STEMS, type Stem } from './truckVoice.ts'

/** The user's pick, 2026-12-26: D with rumble at 145 % and turbo at 120 % (the listening page's sliders, per cent). */
export const CHOSEN_MIX: Record<Stem, number> = { exhaust: 100, rumble: 145, knock: 100, turbo: 120, air: 100, rest: 100 }
/** A slider's figure as a level: the listening page's curve. */
export const sliderLevel = (percent: number) => (percent / 100) ** 1.5

/** Firing frequency of a four-stroke six: three firings a crank turn, so rpm / 20 Hz (the stand-in without AudioWorklet). */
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
  /** Engine torque counted as full load, N·m (spec ENGINE: 2,300), and boost counted as full, bar. */
  fullTorque: 2300,
  fullBoost: 2.4,
  /** The gears are heard at full from this road speed, m/s. */
  gearsFull: 3,
  /** The driveline's slack taken up: the gearbox's output counts as loaded one way from this torque, N·m; the clunk is full
   *  where the torque has risen by `full` within `time` s; no two within `apart` s. */
  shunt: { loaded: 1500, full: 9000, time: 0.03, apart: 0.35 },
  /** The turbo's flutter: the accelerator lifted (from above `high` to under `low` within `within` s) with this much boost, bar. */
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
  /** For the voice (truckVoice.ts `TruckVoiceParams`): revs, the torque burning makes and boost (0 to 1 of full), whether fuel
   *  burns, the engine brake's stage, the gearbox's input shaft (rpm) and how far its gears are heard, the starter. */
  rpm: number
  load: number
  burning: boolean
  boost: number
  stage: number
  input: number
  gears: number
  starter: boolean
  /** The low air buzzer and the reversing beeper (each sounding now: the beeper's on half included). */
  buzzer: boolean
  beeper: boolean
  /** The indicators' relay closed: a click each time it changes. */
  relay: boolean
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
  rpm: 0, load: 0, burning: false, boost: 0, stage: 0, input: 0, gears: 0, starter: false, buzzer: false, beeper: false, relay: false,
  abs: 0, squeal: 0, squealHz: TRUCK_SOUND.squeal.pitch, crunch: 0, crunchHz: CRUNCH_HZ_DEFAULT, rattle: 0, road: 0, wind: 0, speed: 0,
})

/** The engine brake's stage now: 0 none, 1 the exhaust brake, 2 and 3 the compression-release stages, while it retards. */
export function brakeStage(t: Truck) {
  return t.engine.brakeTorque > 1 ? t.brakes.stalk : 0
}

/** Works out the frame's continuous sound from the truck as it stands. Allocates nothing. */
export function truckMix(t: Truck, out: TruckMix = newTruckMix()): TruckMix {
  const e = t.engine
  const running = e.mode === ENGINE_RUNNING
  const speed = Math.abs(t.speed)
  out.rpm = Math.max(0, e.rpm)
  out.load = running ? clamp01(e.combustion / TRUCK_SOUND.fullTorque) : 0
  out.burning = running && e.combustion > 0
  out.boost = clamp01(e.turbo.boost / TRUCK_SOUND.fullBoost)
  out.stage = running ? brakeStage(t) : 0
  out.input = Math.abs(t.gearbox.input) * RPM
  out.gears = t.gearbox.gear === 0 ? 0 : clamp01(speed / TRUCK_SOUND.gearsFull)
  out.starter = e.mode === ENGINE_CRANKING
  const key = t.controls.key > 0
  out.buzzer = t.air.lowWarning && key
  const b = TRUCK_SOUND.beeper
  out.beeper = t.gearbox.gear < 0 && key && t.time % b.period < b.on
  // The relay keeps the lamps' own beat (lamps.ts).
  const lamps = t.drive.lamps
  out.relay = ((lamps & LAMP.hazards) !== 0 || (key && (lamps & (LAMP.left | LAMP.right)) !== 0)) && ((t.time * FLASH.perMinute) / 60) % 1 < FLASH.lit
  out.abs = t.brakes.absActive ? 1 : 0

  // The tyres: the car's rules over eight wheels, each heard as much as it is loaded.
  const ch = t.chassis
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
  'frontIn', 'frontOut', 'clutchBrake', 'release', 'dump', 'shunt',
] as const
/** Of those, the ones that are the strongest heard rather than a count or a sum. */
const STRONGEST = new Set<string>(['grind', 'dump', 'shunt'])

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
  /** The turbo's flutter: its strength 0 to 1 (0 none). */
  dump = 0
  /** The driveline's slack taken up, one way or the other: the strongest clunk, 0 to 1. */
  shunt = 0
  private chambers = 0
  private spring = false
  private locks = 0
  private front = false
  private clutchBraking = false
  private highAt = -Infinity
  private dumped = true
  /** The way the driveline was last loaded (−1, 0 not yet, 1), its torque a moment ago, N·m, and when it last clunked, s. */
  private pull = 0
  private torqueWas = 0
  private shuntAt = -Infinity

  /** Forgets the last state (after a jump) without making a sound of it. */
  reset(t: Truck) {
    this.chambers = chamberSum(t)
    this.spring = t.brakes.springLamp
    this.locks = t.driveline.lockLamps
    this.front = t.driveline.frontIn
    this.clutchBraking = t.clutch.brakeTorque > 1
    this.highAt = -Infinity
    this.dumped = true
    this.torqueWas = t.driveline.propTorque(Prop.main)
    this.pull = Math.abs(this.torqueWas) > TRUCK_SOUND.shunt.loaded ? Math.sign(this.torqueWas) : 0
    this.shuntAt = -Infinity
    this.clear()
  }

  clear() {
    this.grind = this.knocks = this.collarIn = this.collarOut = this.range = this.split = this.purge = 0
    this.springOn = this.springOff = this.locksIn = this.locksOut = this.frontIn = this.frontOut = this.clutchBrake = 0
    this.release = this.dump = this.shunt = 0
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
      if (t.time - this.highAt < d.within && boost > d.boost) this.dump = Math.max(this.dump, clamp01(boost / TRUCK_SOUND.fullBoost))
    }
    const sh = TRUCK_SOUND.shunt, torque = t.driveline.propTorque(Prop.main)
    if (Math.abs(torque) > sh.loaded && Math.sign(torque) !== this.pull) {
      // Loaded the other way (or for the first time): the teeth have crossed their slack.
      if (t.time - this.shuntAt > sh.apart) {
        this.shunt = Math.max(this.shunt, clamp01(Math.abs(torque - this.torqueWas) / sh.full))
        this.shuntAt = t.time
      }
      this.pull = Math.sign(torque)
    }
    this.torqueWas += (BODY_STEP / sh.time) * (torque - this.torqueWas)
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

/** How much of each part reaches the ear, and where it sits, −1 left to 1 right: outside from behind the truck, and in the cab. As
 *  the user heard them in the listening test. */
export const HEARD: Record<'outside' | 'cab', Record<Stem, readonly [level: number, side: number]>> = {
  outside: { exhaust: [1, -0.35], rumble: [0.85, -0.05], knock: [0.8, 0.25], turbo: [0.8, 0.2], air: [0.9, -0.15], rest: [0.9, 0] },
  cab: { exhaust: [0.42, -0.4], rumble: [0.85, 0], knock: [0.8, 0], turbo: [0.8, 0.15], air: [0.65, -0.3], rest: [1.25, 0] },
}
/** Everything summed, times this: the level the listening test had into its limiter, the cab brought up to match. */
export const PLACE_LEVEL = { outside: 0.75, cab: 0.98 }

/** What the listener hears from where the camera is: each part's level and side (`STEMS`' order), and the distance's toll. */
export interface TruckListener {
  cab: boolean
  level: Float64Array
  side: Float64Array
  gain: number
  /** Air soaking up the highs with distance, Hz; and the cab's walls, for what comes from the road. */
  cutoff: number
  road: number
}

export const TRUCK_LISTENER = {
  /** Nothing is lost this close, m (the chase camera sits about 16 m off). */
  near: 16,
  /** The road's noise through the cab's floor, Hz. */
  cabRoad: 1500,
  air: 18000,
  airRange: 60,
}

export const newTruckListener = (): TruckListener => ({ cab: false, level: new Float64Array(STEMS.length), side: new Float64Array(STEMS.length), gain: 1, cutoff: TRUCK_LISTENER.air, road: TRUCK_LISTENER.air })

/**
 * The mix for a listener in the cab, or `distance` m from the engine: `left` and `ahead` the cosines between the truck's left and
 * its front and the direction from the engine to the listener, `across` how far to the right of the view the engine is, −1 to 1.
 */
export function truckListener(cab: boolean, distance: number, left: number, ahead: number, across: number, out: TruckListener = newTruckListener()) {
  const L = TRUCK_LISTENER, heard = HEARD[cab ? 'cab' : 'outside']
  out.cab = cab
  // On the truck's left (its exhaust) or its right; 1 from straight behind or in front, as in the listening test.
  const s = clamp01((left + 1) / 2), pipe = (0.55 + 0.45 * s) / 0.775, block = (0.45 + 0.3 * (1 - s)) / 0.6
  for (let i = 0; i < STEMS.length; i++) {
    const [level, side] = heard[STEMS[i]]
    if (cab) {
      out.level[i] = level
      out.side[i] = side
    } else {
      out.level[i] = level * (STEMS[i] === 'exhaust' ? pipe : STEMS[i] === 'knock' || STEMS[i] === 'turbo' ? block : 1)
      // Behind the truck its left is the listener's left; in front, the listener's right; beside it, neither.
      out.side[i] = Math.max(-0.9, Math.min(0.9, across - ahead * side))
    }
  }
  const d = Math.max(0.5, distance)
  out.gain = cab || d <= L.near ? 1 : L.near / d
  out.cutoff = cab ? L.air : L.air / (1 + d / L.airRange)
  out.road = cab ? L.cabRoad : out.cutoff
  return out
}
