/**
 * The Titan's air system (TRUCK.md 2.8, 3.5): an engine-driven compressor, its governor and dryer, a four-circuit
 * protection valve and four reservoirs, and every user's draw on them.
 *
 * - **Compressor:** free air in proportion to engine rpm (600 l/min at 1,800 rpm), falling to 80 % of that at the cut-out
 *   pressure; it runs whenever the crank turns. It pumps through the dryer and its check valve into a small gallery.
 * - **Governor:** senses the gallery. Unloads the compressor at 8.5 bar (the dryer purges its cartridge then: a hiss, an
 *   event) and loads it again at 7.2.
 * - **Protection valve:** the gallery feeds each circuit through its own valve. The service circuits' valves always let air
 *   in; parking's opens at 6.0 bar in the gallery, auxiliary's at 6.5: so from empty the service circuits fill first.
 *   Above 7.0 bar air may also flow back out of a circuit, so above it the four share one store (and the governor, sensing
 *   the gallery, sees any of them used); below it each keeps what it has.
 * - **Users:** service chambers (brakes.ts, front axles from the front circuit, rear from the rear) and spring chambers
 *   (parking circuit) take their volume times the pressure they rise by. From the auxiliary circuit: a range shift, a
 *   splitter shift, each lock and the front drive's collar as it starts to move (`watch`), the clutch assist per press, the
 *   horn while blown. A leak per circuit (off; for tests and later faults).
 * - **Clutch assist:** below 5 bar in the auxiliary circuit the same foot travels the pedal less (`clutchPedal`), down to
 *   90 % of its travel with none: the clutch still frees, but the clutch brake cannot be reached.
 * - **Low air:** the lamp and buzzer below 5.0 bar in either service circuit (clears at 5.2).
 *
 * Pressures are gauge, bar. Each tank holds pressure × volume (bar·l): a user's draw of V litres raised by Δp takes V·Δp;
 * free air from the compressor adds its litres times the air's 1.013 bar. One step per body step (contracts AIR_STEP),
 * explicit: the fastest node (the 2 l gallery on four 20 l/(s·bar) valves) has a time constant of 25 ms against a 1 ms
 * step. State lives in the truck's buffer; no allocation in a step; the same inputs give the same results.
 */

import { AIR } from '../spec.ts'
import type { StateLayout, StateSlice } from './contracts.ts'
import type { Gearbox } from './gearbox.ts'
import { LOCKS, LockPhase, type Driveline } from './driveline.ts'

/** The four circuits, in the order of their tanks. */
export const Circuit = { serviceFront: 0, serviceRear: 1, parking: 2, auxiliary: 3 } as const
export const CIRCUITS = 4
export const CIRCUIT_NAMES = ['service, front axles', 'service, rear axles', 'parking (spring brakes)', 'auxiliary'] as const
const VOLUME = [AIR.tanks.serviceFront, AIR.tanks.serviceRear, AIR.tanks.parking, AIR.tanks.auxiliary] as const
/** Each circuit's valve starts to let air in at this gallery pressure, bar (fully open `ramp` above it); the service
 *  circuits' always do. */
const OPEN = [-Infinity, -Infinity, AIR.parkingOpen, AIR.auxOpen] as const

/** Things that happen, one per step at most, for messages, lamps and sounds. */
export const AirEvent = {
  none: 0,
  /** The governor unloaded the compressor; the dryer purges (a hiss). */
  cutOut: 1,
  /** The governor loaded the compressor again. */
  cutIn: 2,
  lowOn: 3,
  lowOff: 4,
  /** The clutch pressed with too little air for its assist. */
  clutchHeavy: 5,
} as const

export const AIR_MESSAGES: Record<number, string> = {
  [AirEvent.lowOn]: 'Low air! Stop safely and let the engine fill the tanks: below 5.5 bar the spring brakes come on.',
  [AirEvent.clutchHeavy]: 'Low air: the clutch is heavy and the clutch brake out of reach. Let the tanks fill.',
}

/** What the air system is given each step. */
export interface AirInputs {
  /** Engine speed, rpm (the compressor turns with the crank). */
  rpm: number
  /** Horn, 1 while blown. */
  horn: number
  /** The driver's clutch pedal, 0 up to 1 floored (for the assist's air). */
  clutch: number
}

// State slots.
const P = 0 // 4 circuits' pressures, bar
const GALLERY = 4
const LOADED = 5 // compressor pumping (1) or unloaded (0)
const PURGE = 6 // dryer purge time left, s
const FLOW = 7 // free air pumped this step, l/s
const EVENT = 8
const LOW = 9 // the low air lamp
const CLUTCH_DOWN = 10 // pedal pressed past clutchPress (one use of air per press)
const PREV_RANGE = 11 // the range's and splitter's collars moving last step; the front drive's; each lock moving
const PREV_SPLIT = 12
const PREV_FRONT = 13
const PREV_LOCK = 14 // 7
const USED = 21 // 4: bar·l taken from each circuit so far (tests, readouts)
const PUMPED = 25 // free air pumped so far, l
const LEAK = 26 // 4: each circuit's leak, bar·l a second (0: none)
const SIZE = 30

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

export class Air {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SIZE)
  private ev = 0

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('air', SIZE)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  /** A new drive: every tank at cut-out (the default), or empty ("start cold"). The compressor loaded when not full. */
  reset(full = AIR.startFull) {
    const s = this.s
    s.fill(0)
    const p = full ? AIR.cutOut : 0
    for (let c = 0; c < CIRCUITS; c++) s[P + c] = p
    s[GALLERY] = p
    s[LOADED] = full ? 0 : 1
    s[LOW] = p < AIR.lowWarning ? 1 : 0
  }

  // ---- Readouts -----------------------------------------------------------------------------------------------------

  /** Circuit c's pressure, bar (gauge). */
  pressure(c: number) { return this.s[P + c] }
  /** Sets a circuit's pressure (a test's or a drive's start). */
  setPressure(c: number, bar: number) { this.s[P + c] = Math.max(0, bar) }
  get gallery() { return this.s[GALLERY] }
  set gallery(bar: number) { this.s[GALLERY] = Math.max(0, bar) }
  get frontService() { return this.s[P + Circuit.serviceFront] }
  get rearService() { return this.s[P + Circuit.serviceRear] }
  get parking() { return this.s[P + Circuit.parking] }
  get auxiliary() { return this.s[P + Circuit.auxiliary] }
  /** The compressor is pumping (the governor has it loaded). */
  get loaded() { return this.s[LOADED] > 0 }
  /** Free air pumped this step, l/s. */
  get flow() { return this.s[FLOW] }
  /** The dryer is purging (the hiss after each cut-out). */
  get purging() { return this.s[PURGE] > 0 }
  /** The low air lamp and buzzer. */
  get lowWarning() { return this.s[LOW] > 0 }
  get event() { return this.s[EVENT] }
  /** bar·l taken from circuit c so far; free air pumped so far, l. */
  used(c: number) { return this.s[USED + c] }
  get pumped() { return this.s[PUMPED] }
  /** A leak from circuit c, bar·l a second (0 for none). */
  setLeak(c: number, rate: number) { this.s[LEAK + c] = Math.max(0, rate) }
  leak(c: number) { return this.s[LEAK + c] }

  // ---- Users ----------------------------------------------------------------------------------------------------------

  /**
   * Takes air from circuit c to fill `volume` litres by `rise` bar (a chamber or cylinder from vent to its pressure:
   * rise = that pressure). Never more than the tank holds. Returns the bar·l taken.
   */
  take(c: number, volume: number, rise: number) {
    if (volume <= 0 || rise <= 0) return 0
    const s = this.s
    const have = s[P + c] * VOLUME[c]
    const want = volume * rise
    const got = want < have ? want : have
    s[P + c] = (have - got) / VOLUME[c]
    s[USED + c] += got
    return got
  }

  /**
   * The clutch pedal's travel for the driver's foot (0 up to 1 floored) with the auxiliary circuit's air: full travel at
   * or above clutchAssistBar, shrinking to clutchNoAir of it with no air.
   */
  clutchPedal(foot: number) {
    const reach = AIR.clutchNoAir + (1 - AIR.clutchNoAir) * clamp01(this.s[P + Circuit.auxiliary] / AIR.clutchAssistBar)
    return foot * reach
  }

  /**
   * One step of h (AIR_STEP): the compressor and governor, the protection valve, leaks, the horn and the clutch assist.
   * Brakes (brakes.ts) and the collars (`watch`) take their air from the circuits as they act, before or after this.
   */
  step(h: number, i: AirInputs) {
    const s = this.s
    this.ev = AirEvent.none

    // Governor, on the gallery.
    const pg = s[GALLERY]
    if (s[LOADED] && pg >= AIR.cutOut) {
      s[LOADED] = 0
      s[PURGE] = AIR.purgeTime
      this.raise(AirEvent.cutOut)
    } else if (!s[LOADED] && pg <= AIR.cutIn) {
      s[LOADED] = 1
      this.raise(AirEvent.cutIn)
    }
    if (s[PURGE] > 0) s[PURGE] = Math.max(0, s[PURGE] - h)

    // Compressor: free air in proportion to rpm, less as the pressure rises; through the dryer's check valve.
    let flow = 0
    if (s[LOADED] && i.rpm > 0) {
      flow = ((AIR.flowLpm / 60) * i.rpm) / AIR.flowRpm
      flow *= Math.max(0, 1 - ((1 - AIR.atCutOut) * pg) / AIR.cutOut)
    }
    s[FLOW] = flow
    s[PUMPED] += flow * h
    let gallery = pg * AIR.protection.gallery + flow * AIR.atm * h

    // The protection valve: each circuit's valve, both ways, from the pressures at the step's start (explicit).
    const { conductance: k, ramp, shareAbove } = AIR.protection
    for (let c = 0; c < CIRCUITS; c++) {
      const pc = s[P + c]
      let q = 0 // bar·l a second into the circuit
      if (pg > pc) q = k * clamp01((pg - OPEN[c]) / ramp) * (pg - pc)
      else if (pc > pg) q = -k * clamp01((pc - shareAbove) / ramp) * (pc - pg)
      const dn = q * h
      gallery -= dn
      s[P + c] = Math.max(0, pc + dn / VOLUME[c] - (s[LEAK + c] * h) / VOLUME[c])
    }
    s[GALLERY] = Math.max(0, gallery / AIR.protection.gallery)

    // Low air, on the lower service circuit.
    const low = Math.min(s[P + Circuit.serviceFront], s[P + Circuit.serviceRear])
    if (!s[LOW] && low < AIR.lowWarning) {
      s[LOW] = 1
      this.raise(AirEvent.lowOn)
    } else if (s[LOW] && low > AIR.lowWarning + 0.2) {
      s[LOW] = 0
      this.raise(AirEvent.lowOff)
    }

    // The horn, and the clutch assist (one cylinder-full per press).
    if (i.horn > 0.5) this.take(Circuit.auxiliary, AIR.use.hornPerS * h, AIR.atm)
    const pressed = s[CLUTCH_DOWN] ? i.clutch > AIR.clutchPress - 0.1 : i.clutch > AIR.clutchPress
    if (pressed && !s[CLUTCH_DOWN]) {
      const pa = s[P + Circuit.auxiliary]
      this.take(Circuit.auxiliary, AIR.use.clutch, pa)
      if (pa < AIR.clutchAssistBar) this.raise(AirEvent.clutchHeavy)
    }
    s[CLUTCH_DOWN] = pressed ? 1 : 0
    s[EVENT] = this.ev
  }

  /**
   * The gearbox's and driveline's air users: a cylinder-full from the auxiliary circuit as the range or splitter starts to
   * move, as the front drive's collar starts to shift, and as each lock leaves "out" (its fork pushed by air; it comes
   * out on its spring). Call once per body step, after the driveline's sub-steps. The gearbox and driveline already refuse
   * to move these below their least pressure (spec rangeMinBar, splitMinBar, lockMinBar), reading `auxiliary`.
   */
  watch(gearbox: Gearbox, driveline: Driveline) {
    const s = this.s
    const pa = s[P + Circuit.auxiliary]
    const range = gearbox.range.shifting ? 1 : 0
    if (range && !s[PREV_RANGE]) this.take(Circuit.auxiliary, AIR.use.range, pa)
    s[PREV_RANGE] = range
    const split = gearbox.split.shifting ? 1 : 0
    if (split && !s[PREV_SPLIT]) this.take(Circuit.auxiliary, AIR.use.splitter, pa)
    s[PREV_SPLIT] = split
    const front = driveline.frontShifting ? 1 : 0
    if (front && !s[PREV_FRONT]) this.take(Circuit.auxiliary, AIR.use.lock, pa)
    s[PREV_FRONT] = front
    for (let k = 0; k < LOCKS; k++) {
      const moving = driveline.lockPhase(k) !== LockPhase.out ? 1 : 0
      if (moving && !s[PREV_LOCK + k]) this.take(Circuit.auxiliary, AIR.use.lock, pa)
      s[PREV_LOCK + k] = moving
    }
  }

  private raise(e: number) {
    // Low air and the clutch's warning matter more than the governor's clicks; the clutch's (about what the driver is
    // doing now) is raised last, so it wins.
    if (this.ev === AirEvent.none || e === AirEvent.lowOn || e === AirEvent.clutchHeavy) this.ev = e
  }
}
