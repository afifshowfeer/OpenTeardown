/**
 * The driver's assists (TRUCK.md 3.10, phase 7): levels that work the truck's controls as a driver's feet and hand
 * would, never the physics (but for Realistic's synchronisers, below). Each body step they turn the driver's `Controls` into the controls the parts feel (`out`); they
 * think at 100 Hz (ASSIST_STEP) and hold what they decided in between. Everything they remember lives in the truck's state
 * buffer, so a replay or a snapshot goes on exactly.
 *
 * - **Ultra Realistic (3):** the driver's controls, untouched, on the truck's own box of bare dogs. Double clutching, grinds,
 *   refusals, stalls and the clutch brake are the driver's.
 * - **Realistic (0):** the driver's controls too, on the same box, with the matching done for them: one press of the clutch a
 *   shift. A synchronising torque on the input shaft (gearbox.ts, `synchro`) brings it to the gear's speed while the clutch is
 *   down, and the assist's foot holds the engine at the speed the clutch will meet (`realSync`), and at the new split's while the
 *   splitter goes over, so nothing needs a blip. The pedal stops short of the clutch brake (the synchronising stops the
 *   shafts at a standstill). With the clutch up a gear is refused. Range and splitter are the driver's to preselect.
 * - **Helped (1, the default):** the driver keeps the accelerator, brake, steering, lever, range switch and splitter button.
 *   The assist works the clutch: it lets it in when pulling away (by the revs, as a careful foot does) and takes it out
 *   when the truck slows to a stop. When the hand moves the lever out of its gear it does what a skilled driver's feet do
 *   through a double clutch: off the accelerator, clutch down, into neutral, clutch up, the revs brought to the new gear's
 *   (waiting on the way up, blipping on the way down), clutch down, the lever let in, clutch up, the accelerator given back.
 *   When the splitter button is pressed in gear it lifts the accelerator until the splitter goes, matches the revs, and gives
 *   the accelerator back. The driver's own clutch pedal always counts (the deeper of the two).
 * - **Automatic (2):** an automated manual on the same 18 ratios. The driver's lever is a selector (*provisional*): pushed
 *   forward in any plane but the R/L one, Drive; the R slot, reverse; the L slot, Drive held in low range; anywhere else
 *   neutral. It chooses the starting gear by load and slope, shifts up and down by the revs and the accelerator, skips
 *   gears when it can, splits and changes range itself, and breaks the torque for every shift as a real one does (no
 *   seamless shifting). `autoHold` holds the gear (it still shifts down to keep the engine running and up before the
 *   governor); `autoShift` + / − asks one gear up or down.
 *
 * All levels drive the same parts through the same rules (contracts.ts): nothing here engages a gear the gearbox would
 * refuse. **Anti-stall** (`antiStall`, at Realistic and Ultra Realistic; off by default, *provisional*) is the car's rule given the truck's figures: a
 * floor under the driver's clutch pedal that holds it at the bite while the revs sag, presses it further as they fall towards
 * a stall and quickly when stopping in gear, and lets it come up again at a foot's pace once they recover (Helped and
 * Automatic work the clutch themselves). No allocation in a step.
 */

import { AXLE_RATIO, CLUTCH, DRIVELINE, ENGINE, G, GEARBOX, TYRE } from '../spec.ts'
import {
  ASSIST_STEP, BODY_STEP, CONTROL_KEYS, newControls, packControls, unpackControls,
  type Controls, type StateLayout, type StateSlice,
} from './contracts.ts'
import { fullTorque, frictionTorque, indicatedTorque } from './engine.ts'
import { GearEvent, MAIN_L, MAIN_R, RANGE_RATIO, SPLIT_RATIO, mainRatio } from './gearbox.ts'
import { DogPhase } from './dog.ts'
import { selection, slotGear, slotTarget } from './shifter.ts'
import { RPM } from './table.ts'
import type { Truck } from './truck.ts'

export const Assist = { real: 0, helped: 1, automatic: 2, ultra: 3 } as const
/** By level. */
export const ASSIST_NAMES = ['Realistic', 'Helped', 'Automatic', 'Ultra Realistic'] as const
/** The levels from the least help to the most, as the menus show them. */
export const ASSIST_ORDER = [Assist.ultra, Assist.real, Assist.helped, Assist.automatic] as const
/** The clutch, the lever and the revs are the driver's own. */
export const isManual = (level: number) => level === Assist.real || level === Assist.ultra

/** Shift phases (Helped's lever moves and splits, Automatic's every shift). */
export const Phase = { idle: 0, out: 1, match: 2, into: 3, release: 4, split: 5, standstill: 6 } as const
export const PHASE_NAMES = ['idle', 'out', 'match', 'in', 'release', 'split', 'standstill'] as const

/** The clutch the launch control works: 0 up, 1 floored. Its states. */
export const Launch = { locked: 0, open: 1, slipping: 2 } as const

/** Overall ratio, wheel to input shaft, for a gear 1 to 18 (−1 to −4 reverse), signed; 0 neutral. */
export function gearRatio(gear: number) {
  if (gear === 0) return 0
  const s = selection(gear)
  return mainRatio(s.main) * RANGE_RATIO[s.range] * SPLIT_RATIO[s.split]
}

/** The engine's rpm in a gear at a road speed, m/s (positive forwards). */
export function rpmAt(gear: number, speed: number) {
  return ((speed / TYRE.rollingRadius) * AXLE_RATIO * DRIVELINE.transferRatio * gearRatio(gear)) * RPM
}

/** The force at the tyres, N, from an engine torque in a gear, through every mesh (1.5 % each, about 10 of them). */
export function wheelForce(gear: number, torque: number) {
  return (torque * Math.abs(gearRatio(gear)) * AXLE_RATIO * DRIVELINE.transferRatio * 0.86) / TYRE.rollingRadius
}

/** The accelerator at which the engine pushes nothing at an rpm (floating). */
export function zeroTorqueThrottle(rpm: number) {
  const share = frictionTorque(rpm) / Math.max(1, indicatedTorque(rpm))
  return Math.pow(Math.min(1, Math.max(0, share)), 1 / ENGINE.pedalExponent)
}

/** The clutch pedal for a share of full clamp (clutch.ts `clutchEngagement` turned round). */
export function pedalFor(engagement: number) {
  return CLUTCH.biteStart - CLUTCH.biteSpan * Math.sqrt(Math.min(1, Math.max(0, engagement)))
}

/**
 * Why the level cannot change now, or ''. To or from Realistic and Ultra Realistic only standing still in neutral: the clutch and
 * the revs change hands. (Helped and Automatic change over on the move, as they always have.)
 */
export function changeLock(truck: Truck, from: number, to: number): string {
  if (from === to || !(isManual(from) || isManual(to))) return ''
  const first = Math.abs(truck.speed) > 0.3 ? 'Stop first' : truck.gearbox.neutral ? '' : 'Neutral first'
  return first && `${first}: ${ASSIST_NAMES[isManual(to) ? to : from]} can only be switched on or off standing still in neutral.`
}

/** Splitting down to direct now would ask the engine for more revs than it reaches: the splitter would hang between the two, with no drive. */
export function splitTooFast(truck: Truck) {
  const box = truck.gearbox
  return box.main.engaged && box.split.actual === 1 && !box.split.shifting && !box.range.shifting &&
    Math.abs(box.input / SPLIT_RATIO[1]) * RPM > REACH_RPM
}

/** Pressed past the bite, short of the clutch brake. */
const CLUTCH_DOWN = 0.9
/** Realistic: as far as the pedal goes, short of the clutch brake. */
const CAR_FLOOR = CLUTCH.brakeFrom - 0.01
/** Clean dog window the assists aim inside, rpm (the collar takes 40). */
const MATCH_RPM = 25
/**
 * The mainshaft's speed, rpm, under which a gear goes in with the shafts stopped by the clutch brake: the dog collars' grind
 * limit less their hysteresis, so only a shift the collar would refuse waits (in neutral, the clutch down, until the truck
 * slows to it or gains the speed to match). *Provisional*, after phase 12.
 */
const STILL_DELTA = GEARBOX.dog.grind - GEARBOX.dog.hysteresis
/** Launch: the revs the clutch lets in at, rpm: idle and a share of the accelerator; the revs it opens below. */
const LAUNCH_RPM = 700
const LAUNCH_THROTTLE_RPM = 700
const OPEN_RPM = 560
/** The longest a shift phase may take before the assist starts it again, s. */
const PHASE_LIMIT = 3
/**
 * Automatic: the most revs it will match a gear to, rpm (just under the governor's cut, which the engine cannot pass in
 * neutral), and how long a split may wait for the splitter before it is given up for a whole shift, s (*provisional*,
 * phase 12).
 */
const REACH_RPM = ENGINE.cutRpm - 100
const SPLIT_WAIT = 0.5
/** Automatic: the time a split upshift takes, as its speed-lost guess uses it, s (*provisional*, phase 12). */
const SPLIT_TIME = 0.35
/**
 * How fast the revs fall in neutral on the engine's friction alone with the clutch up (the exhaust brake off, as it is once
 * the revs are near the gear's), rpm/s: measured 475 to 585 between 900 and 1,500 rpm (phase 12).
 */
const REV_FALL = 500
/** Automatic: the least time between shifts, s; the revs it shifts at. */
const SHIFT_GAP = 1.2
/** How long the assist lets the teeth grind before pulling the lever back and matching again, s (*provisional*). */
const GRIND_LIMIT = 0.15
const AUTO_TOP = 18
/** Automatic's highest starting gear (*provisional*). */
const START_MOST = 5

// State slots (after the packed output controls).
const OUT = 0
const N_OUT = CONTROL_KEYS.length
const TICK = N_OUT
const PHASE = N_OUT + 1
const TIMER = N_OUT + 2
const TARGET = N_OUT + 3 // gear 1 to 18 (−1 to −4) the shift heads for; 0 neutral
const CLUTCH_A = N_OUT + 4 // the assist's clutch pedal
const LAUNCH = N_OUT + 5
const LAST_SPLIT = N_OUT + 6
const LAST_AUTO = N_OUT + 7 // the driver's autoShift last tick
const SINCE = N_OUT + 8 // time since the last shift, s
const THROTTLE = N_OUT + 9 // the assist's own accelerator during a shift (−1: the driver's)
const LEVER_X = N_OUT + 10 // where the assist's hand pulls the lever (Helped and Automatic during a shift)
const LEVER_Y = N_OUT + 11
const LEVER_F = N_OUT + 12 // −1: the driver's hand
const SPEED_PREV = N_OUT + 13
const ACCEL = N_OUT + 14 // the truck's acceleration along its heading, filtered, m/s²
const RANGE_A = N_OUT + 15 // Automatic's range switch and splitter button
const SPLIT_A = N_OUT + 16
const LEVEL = N_OUT + 17 // the level the shift started in (a change of level mid-shift starts over)
const RELEASE_FROM = N_OUT + 18
const RETRY = N_OUT + 19 // a refusal at rest: the lever back to the rail before trying again
const BRAKE_A = N_OUT + 20 // the assist's hand on the engine brake stalk (the revs brought down for an upshift)
const ANTI = N_OUT + 21 // anti-stall's floor under the driver's clutch pedal (Realistic, Ultra Realistic)
const SYNC = N_OUT + 22 // Realistic: a clutch shift is in hand (out of gear with the clutch down, until it has met again)
const SIZE = N_OUT + 23

/** Anti-stall (Realistic, Ultra Realistic): below `HOLD` rpm the clutch may not come up further, below `BACK` it is pressed back down (faster the
 *  nearer the stall); stopping in gear (brake on, foot off the accelerator) it is pressed at `PRESS` a second below
 *  `STOP_RPM`; once the revs are back over `HOLD`, the floor drops at `LET` a second (a foot easing up through the bite).
 *  The truck's idle governor holds 600 rpm with any load it can; it stalls at 300. *provisional* */
const ANTI_STALL = { HOLD: 540, BACK: 470, STOP_RPM: 590, PRESS: 6, LET: 0.8 } as const

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

export class Assists {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SIZE)
  /** What the parts feel this step. */
  readonly out: Controls = newControls()

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('assists', SIZE)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  get phase() { return this.s[PHASE] }
  get target() { return this.s[TARGET] }
  get launch() { return this.s[LAUNCH] }

  /** A new drive (or the truck put somewhere): nothing in hand. With the truck, the clutch where its start left it. */
  reset(truck?: Truck) {
    const s = this.s
    s.fill(0)
    s[THROTTLE] = -1
    s[LEVER_F] = -1
    s[PHASE] = Phase.idle
    s[SINCE] = SHIFT_GAP
    if (truck) {
      const box = truck.gearbox
      s[LAUNCH] = box.main.engaged && Math.abs(truck.speed) < 0.5 ? Launch.open : Launch.locked
      s[CLUTCH_A] = s[LAUNCH] === Launch.open ? CLUTCH_DOWN : 0
      s[LAST_SPLIT] = truck.controls.split
      s[RANGE_A] = truck.controls.range
      s[SPLIT_A] = truck.controls.split
      s[TARGET] = box.gear
      packControls(truck.controls, s, OUT)
    }
  }

  /** One body step: decides at 100 Hz, and returns the controls the parts feel (`out`). */
  step(h: number, driver: Controls, truck: Truck): Controls {
    const s = this.s
    const every = Math.max(1, Math.round(ASSIST_STEP / BODY_STEP))
    if (s[TICK] % every === 0) this.think(ASSIST_STEP, driver, truck)
    s[TICK]++
    // The driver's foot and hand on everything the assist does not hold, every step (they are read at 1 kHz).
    const o = this.out
    unpackControls(s, OUT, o)
    // The clutch the parts felt last step (anti-stall holds it there while the revs sag).
    const lastClutch = o.clutch
    const level = driver.assist
    o.brake = driver.brake
    o.steer = driver.steer
    o.engineBrake = isManual(level) ? driver.engineBrake : Math.max(driver.engineBrake, s[BRAKE_A])
    o.parkBrake = driver.parkBrake
    o.locks = driver.locks
    o.frontDrive = driver.frontDrive
    o.handThrottle = driver.handThrottle
    o.key = driver.key
    o.horn = driver.horn
    o.lamps = driver.lamps
    o.assist = level
    o.autoShift = driver.autoShift
    o.autoHold = driver.autoHold
    o.antiStall = driver.antiStall
    if (isManual(level)) {
      unpackControls(this.pack(driver), 0, o)
      if (driver.antiStall) o.clutch = this.antiStall(h, driver, truck, lastClutch)
      else s[ANTI] = 0
      if (level === Assist.real) {
        o.clutch = Math.min(Math.max(o.clutch, s[CLUTCH_A]), CAR_FLOOR)
        if (s[THROTTLE] >= 0) o.throttle = s[THROTTLE]
        if (splitTooFast(truck)) o.split = 1
      }
    } else {
      o.throttle = s[THROTTLE] >= 0 ? s[THROTTLE] : driver.throttle
      o.clutch = Math.max(driver.clutch, s[CLUTCH_A])
      if (s[LEVER_F] >= 0) {
        o.leverX = s[LEVER_X]; o.leverY = s[LEVER_Y]; o.leverForce = s[LEVER_F]
      } else {
        o.leverX = driver.leverX; o.leverY = driver.leverY; o.leverForce = driver.leverForce
      }
      if (level === Assist.helped) {
        o.range = driver.range
        o.split = s[PHASE] === Phase.split ? s[SPLIT_A] : driver.split
      } else {
        o.range = s[RANGE_A]
        o.split = s[SPLIT_A]
      }
    }
    packControls(o, s, OUT)
    return o
  }

  /** Anti-stall at Realistic and Ultra Realistic: the clutch pedal the parts feel, never less than the driver's (see ANTI_STALL). */
  private antiStall(h: number, d: Controls, truck: Truck, last: number) {
    const s = this.s, e = truck.engine, box = truck.gearbox
    const pedal = d.clutch
    if (!e.running || !box.main.engaged) {
      s[ANTI] = 0
      return pedal
    }
    const rpm = e.rpm, A = ANTI_STALL
    let floor = s[ANTI]
    // Stopping in gear (brake on, foot off): pressed once the revs fall towards idle, and kept down while the truck stands.
    const stopping = d.brake > 0.05 && d.throttle < 0.02
    if (stopping && (rpm < A.STOP_RPM || Math.abs(truck.speed) < 0.5)) floor = Math.max(floor, pedal) + A.PRESS * h
    else if (rpm < A.BACK) floor = Math.max(floor, last) + (0.5 + 10 * clamp01((A.BACK - rpm) / (A.BACK - ENGINE.stallRpm))) * h
    else if (rpm < A.HOLD || (stopping && rpm < A.STOP_RPM + 150)) floor = Math.max(floor, last)
    else floor -= A.LET * h
    floor = clamp01(floor)
    s[ANTI] = floor
    return Math.max(pedal, floor)
  }

  private readonly packed = new Float64Array(N_OUT)
  private pack(c: Controls) {
    packControls(c, this.packed, 0)
    return this.packed
  }

  // ---- Thinking, at 100 Hz ------------------------------------------------------------------------------------------

  private think(h: number, d: Controls, truck: Truck) {
    const s = this.s
    const speed = truck.speed
    s[ACCEL] += (((speed - s[SPEED_PREV]) / h) - s[ACCEL]) * Math.min(1, h / 0.5)
    s[SPEED_PREV] = speed
    s[SINCE] += h
    s[BRAKE_A] = 0
    const level = d.assist
    if (level !== s[LEVEL]) {
      // A new level: start clean (the driver's hand and feet back), the clutch where it is needed now.
      s[LEVEL] = level
      this.endShift()
      s[RANGE_A] = truck.gearbox.range.actual
      s[SPLIT_A] = truck.gearbox.split.actual
      s[LAST_SPLIT] = d.split
    }
    if (isManual(level)) {
      s[PHASE] = Phase.idle
      if (level === Assist.real) this.realSync(h, d, truck)
      else s[CLUTCH_A] = 0
      return
    }
    if (s[PHASE] !== Phase.idle) s[TIMER] += h
    // Whatever is in hand: the revs falling towards a stall with a gear in and the clutch up, the clutch goes down (a driver's
    // left foot when braking hard), and a shift in hand is given up.
    const box = truck.gearbox, e = truck.engine
    if (e.running && box.main.engaged && e.rpm < OPEN_RPM - 20 && s[CLUTCH_A] < CLUTCH_DOWN && d.clutch < CLUTCH_DOWN && s[PHASE] !== Phase.standstill) {
      this.endShift()
      s[LAUNCH] = Launch.open
      s[CLUTCH_A] = CLUTCH_DOWN
    }
    if (level === Assist.helped) this.helped(h, d, truck)
    else this.automatic(h, d, truck)
    // The launch control works the clutch whenever no shift holds it.
    if (s[PHASE] === Phase.idle || s[PHASE] === Phase.release) this.launchClutch(h, d, truck)
  }

  /**
   * Realistic: the engine brought to the speed the shift needs, by the accelerator alone, while the driver cannot (their foot
   * counts again as soon as the speeds have met). In a clutch shift, from the box coming out of gear with the clutch down until
   * the plates turn together again; in a split, while the splitter is on its way over.
   */
  private realSync(h: number, d: Controls, truck: Truck) {
    const s = this.s, box = truck.gearbox, e = truck.engine
    s[THROTTLE] = -1
    s[CLUTCH_A] = Math.max(0, s[CLUTCH_A] - 2 * h)
    if (!e.running) {
      s[SYNC] = 0
      return
    }
    const engaged = box.main.engaged
    if (box.neutral) s[SYNC] = d.clutch > 0.5 ? 1 : 0
    else if (engaged && (d.clutch < 0.1 || (d.clutch < CLUTCH.biteStart && Math.abs(e.rpm - box.input * RPM) < 40))) s[SYNC] = 0
    const splitting = engaged && box.split.shifting
    if (!s[SYNC] && !splitting) return
    const main = engaged ? box.main.gear : truck.shifter.heading
    if (main === 0) return
    const gear = this.gearOf(main, engaged ? box.range.actual : d.range, !engaged || splitting ? d.split : box.split.actual)
    const want = this.wantRpm(truck, gear)
    if (want < ENGINE.idleRpm + 50) {
      // Slower than the engine idles: a split's cone cannot pull the idling engine down, so the clutch is dipped for it.
      if (splitting) s[CLUTCH_A] = CLUTCH_DOWN
      return
    }
    if (want > REACH_RPM) return
    this.matchRevs(e.rpm, want)
    s[BRAKE_A] = 0
  }

  /** Gives the driver back the accelerator and the lever; no shift in hand. */
  private endShift() {
    const s = this.s
    s[PHASE] = Phase.idle
    s[TIMER] = 0
    s[THROTTLE] = -1
    s[LEVER_F] = -1
  }

  /**
   * The clutch when pulling away and stopping. Open (pressed) at a standstill in gear with the accelerator off; letting in by
   * the revs when the accelerator goes down (the clamp grows while the engine is above its launch revs and falls when it
   * drags below them), locked once the plates turn together; opened again when the revs fall towards a stall.
   */
  private launchClutch(h: number, d: Controls, truck: Truck) {
    const s = this.s
    const box = truck.gearbox
    const e = truck.engine
    const rpm = e.rpm
    const inGear = box.main.engaged
    if (s[PHASE] === Phase.release) {
      // After a shift: the clutch comes up over 0.3 s (or by the launch's rule when slow), then the accelerator is the driver's.
      const t = s[TIMER]
      s[CLUTCH_A] = Math.max(0, s[RELEASE_FROM] * (1 - t / 0.3))
      if (t >= 0.3) {
        this.endShift()
        s[LAUNCH] = Launch.locked
      } else return
    }
    if (!inGear || !e.running) {
      // In neutral (or stopped): the clutch up, so the engine turns the input and a gear can be matched; a stalled engine's clutch down.
      s[CLUTCH_A] = e.running ? 0 : CLUTCH_DOWN
      s[LAUNCH] = e.running ? Launch.locked : Launch.open
      return
    }
    const slip = Math.abs(e.omega - box.input) * RPM
    const thr = d.assist === Assist.automatic || s[THROTTLE] < 0 ? d.throttle : s[THROTTLE]
    switch (s[LAUNCH]) {
      case Launch.locked:
        s[CLUTCH_A] = 0
        if (rpm < OPEN_RPM && thr < 0.6) {
          s[LAUNCH] = Launch.open
          s[CLUTCH_A] = CLUTCH_DOWN
        }
        break
      case Launch.open:
        s[CLUTCH_A] = CLUTCH_DOWN
        if (thr > 0.03 || d.handThrottle > 0) {
          s[LAUNCH] = Launch.slipping
          s[CLUTCH_A] = pedalFor(0)
        }
        break
      case Launch.slipping: {
        // The clamp, as a share: up while the engine is above its launch revs, down when it drags below them.
        const want = LAUNCH_RPM + LAUNCH_THROTTLE_RPM * thr
        let eng = Math.max(0, (CLUTCH.biteStart - s[CLUTCH_A]) / CLUTCH.biteSpan) ** 2
        eng += h * (rpm - want) * 0.0025
        if (rpm < OPEN_RPM + 40) eng -= h * 3
        eng = clamp01(eng)
        s[CLUTCH_A] = pedalFor(eng)
        if (eng <= 0 && thr <= 0.03 && d.handThrottle <= 0) {
          s[LAUNCH] = Launch.open
          s[CLUTCH_A] = CLUTCH_DOWN
        } else if (slip < 20 && rpm > OPEN_RPM + 60) {
          s[LAUNCH] = Launch.locked
          s[CLUTCH_A] = 0
          s[SINCE] = 0
        }
        break
      }
    }
  }

  // ---- Helped --------------------------------------------------------------------------------------------------------

  private helped(h: number, d: Controls, truck: Truck) {
    const s = this.s
    const box = truck.gearbox
    const handGear = d.leverForce > 0 && Math.abs(d.leverY) > 0.5 ? slotGear(Math.round(d.leverX), Math.sign(d.leverY)) : -1
    const current = box.main.engaged ? box.main.gear : 0
    if (s[PHASE] === Phase.idle || s[PHASE] === Phase.release) {
      // The hand heads for another gear (or neutral, a pull to the rail) than the one in: a main shift, the range and
      // split as preselected (a button pressed with the lever's move goes over in neutral).
      const toNeutral = d.leverForce > 0 && Math.abs(d.leverY) < 0.3 && current !== 0
      if ((handGear > 0 && handGear !== current) || toNeutral) {
        s[LAST_SPLIT] = d.split
        const sel = handGear > 0 ? handGear : 0
        if (Math.abs(truck.speed) < 0.4) this.begin(Phase.standstill, sel)
        else this.begin(Phase.out, sel)
        s[TARGET] = sel > 0 ? this.gearOf(sel, d.range, d.split) : 0
        return
      }
      // A split asked in gear (or the splitter on its way over by itself, a torque break having let it go).
      if ((d.split !== s[LAST_SPLIT] || box.split.shifting) && box.main.engaged) {
        s[LAST_SPLIT] = d.split
        s[SPLIT_A] = d.split
        s[TARGET] = this.gearOf(box.main.gear, box.range.actual, d.split)
        this.begin(Phase.split, 0)
        return
      }
      s[LAST_SPLIT] = d.split
      return
    }
    // The driver changes their mind: the newest wish counts.
    if (s[PHASE] !== Phase.split && handGear > 0 && this.mainOf(s[TARGET]) !== handGear && s[PHASE] !== Phase.into) {
      s[TARGET] = this.gearOf(handGear, d.range, d.split)
    }
    this.shift(h, d, truck)
  }

  /** The gear number for a main collar gear with the range and split. */
  private gearOf(main: number, range: number, split: number) {
    if (main === MAIN_R) return -(1 + split + 2 * range)
    if (main === MAIN_L) return 1 + split
    return (range ? 10 : 2) + 2 * (main - 2) + 1 + split
  }

  private mainOf(gear: number) {
    return gear === 0 ? 0 : selection(gear).main
  }

  private begin(phase: number, _main: number) {
    const s = this.s
    s[PHASE] = phase
    s[TIMER] = 0
  }

  /**
   * One tick of a shift in hand (both levels): out of the old gear, the revs matched, into the new. `TARGET` holds the gear;
   * Helped's range and split are the driver's, Automatic's its own (RANGE_A, SPLIT_A).
   */
  private shift(h: number, d: Controls, truck: Truck) {
    const s = this.s
    const box = truck.gearbox
    const rpm = truck.engine.rpm
    const target = s[TARGET]
    const sel = selection(target)
    const plane = target === 0 ? Math.round(truck.shifter.x) : slotTarget(sel.main).x
    if (s[TIMER] > PHASE_LIMIT && s[PHASE] !== Phase.standstill) {
      // Stuck somewhere (a refusal, the range waiting): start the shift again from neutral.
      s[PHASE] = Phase.out
      s[TIMER] = 0
    }
    switch (s[PHASE]) {
      case Phase.standstill: {
        // At rest: clutch to the floor (the clutch brake stops the shafts), the lever in, then the launch control's.
        s[CLUTCH_A] = 1
        s[THROTTLE] = 0
        s[LEVER_F] = 1
        if (!box.neutral && box.main.gear !== sel.main) {
          // First out of the old gear, to the rail.
          s[LEVER_X] = Math.round(truck.shifter.x)
          s[LEVER_Y] = 0
        } else {
          s[LEVER_X] = plane
          // The lever goes in once the clutch brake has stopped the shafts (as a driver waits for the grind to go), and only
          // while the truck is slow enough for the stopped gear to meet the mainshaft: rolling, it would be refused, again and
          // again (after phase 12: on the rock garden's slope, the brakes off and E pressed at 3.7 km/h).
          const still = Math.abs(box.input) * RPM < 20 && Math.abs(box.mainshaft) * RPM < STILL_DELTA
          if (target !== 0 && Math.abs(box.mainshaft) * RPM >= STILL_DELTA && this.leadRpm(truck, target) >= ENGINE.stallRpm + 200) {
            // Rolling fast enough to match: a moving shift instead.
            s[PHASE] = Phase.out
            s[TIMER] = 0
            break
          }
          if (box.event === GearEvent.refused) s[RETRY] = 1
          if (s[RETRY] && Math.abs(truck.shifter.y) < 0.05) s[RETRY] = 0
          s[LEVER_Y] = target === 0 || !still || s[RETRY] ? 0 : slotTarget(sel.main).y
        }
        if (d.assist === Assist.automatic) { s[RANGE_A] = sel.range; s[SPLIT_A] = sel.split }
        // Done with the main gear in: Automatic's whole gear; Helped's range and split are the driver's, whatever they are now.
        const done = target === 0 ? box.neutral
          : box.main.engaged && box.main.gear === sel.main && (d.assist !== Assist.automatic || box.gear === target)
        if (done) {
          this.endShift()
          s[LAUNCH] = target === 0 ? Launch.locked : Launch.open
          s[CLUTCH_A] = target === 0 ? 0 : CLUTCH_DOWN
          s[SINCE] = 0
        } else if (s[TIMER] > PHASE_LIMIT) {
          // Still not in: back to the rail and try again.
          s[RETRY] = 1
          s[TIMER] = 0
        }
        break
      }
      case Phase.out:
        // Off the accelerator, clutch down, the lever to the rail.
        s[THROTTLE] = 0
        s[CLUTCH_A] = CLUTCH_DOWN
        s[LEVER_X] = Math.round(truck.shifter.x)
        s[LEVER_Y] = 0
        s[LEVER_F] = 1
        if (box.neutral) {
          if (target === 0) {
            this.endShift()
            s[CLUTCH_A] = 0
            s[LAUNCH] = Launch.locked
            break
          }
          if (d.assist === Assist.automatic) { s[RANGE_A] = sel.range; s[SPLIT_A] = sel.split }
          s[PHASE] = Phase.match
          s[TIMER] = 0
        }
        break
      case Phase.match: {
        // Clutch up in neutral so the engine turns the input; across to the new plane; the revs onto the new gear's.
        s[CLUTCH_A] = 0
        s[LEVER_X] = plane
        s[LEVER_Y] = 0
        s[LEVER_F] = 1
        const want = this.leadRpm(truck, target)
        if (this.retarget(d, truck, target, want)) break
        const sectionsReady = !box.range.shifting && !box.split.shifting &&
          box.range.actual === (d.assist === Assist.automatic ? s[RANGE_A] : d.range) &&
          box.split.actual === (d.assist === Assist.automatic ? s[SPLIT_A] : d.split)
        this.matchRevs(rpm, want)
        if (sectionsReady && Math.abs(rpm - want) < MATCH_RPM && Math.abs(truck.shifter.x - plane) < 0.05) {
          s[PHASE] = Phase.into
          s[TIMER] = 0
        }
        if (want < ENGINE.stallRpm + 200 && Math.abs(truck.speed) < 1.5 && Math.abs(box.mainshaft) * RPM < STILL_DELTA) {
          // Too slow to match a moving gear (the truck has nearly stopped): finish it as at a standstill, Automatic in its
          // starting gear.
          s[PHASE] = Phase.standstill
          s[TIMER] = 0
          if (d.assist === Assist.automatic && target !== 0) {
            const g = this.startGear(truck, target > 0 ? Assists.selector(d) || 1 : -1)
            s[TARGET] = g
            const gs = selection(g)
            s[RANGE_A] = gs.range
            s[SPLIT_A] = gs.split
          }
        }
        break
      }
      case Phase.into: {
        // Clutch down, the revs held, the lever in.
        s[CLUTCH_A] = CLUTCH_DOWN
        const want = this.leadRpm(truck, target)
        this.matchRevs(rpm, want)
        s[LEVER_X] = plane
        s[LEVER_Y] = slotTarget(sel.main).y
        s[LEVER_F] = 1
        if (box.main.engaged && box.main.gear === sel.main) {
          s[PHASE] = Phase.release
          s[TIMER] = 0
          s[RELEASE_FROM] = CLUTCH_DOWN
          s[THROTTLE] = -1
          s[LEVER_F] = -1
          s[SINCE] = 0
        } else if ((box.neutral && s[TIMER] > 0.3) || (box.main.phase === DogPhase.grinding && s[TIMER] > GRIND_LIMIT)) {
          // Refused (kicked back), or grinding without catching (the truck slowing on a climb while the clutch is down):
          // out to the rail and match again, as a driver would.
          s[PHASE] = Phase.match
          s[TIMER] = 0
        }
        break
      }
      case Phase.split: {
        // Lift to zero torque until the splitter leaves, then the revs onto the new split's and back on.
        const want = this.leadRpm(truck, this.gearOf(box.main.gear, box.range.actual, s[SPLIT_A]))
        if (d.assist === Assist.automatic && want > REACH_RPM && s[TIMER] > SPLIT_WAIT) {
          // The truck ran on (a descent, the accelerator down) while the splitter waited: the new split's revs are past what
          // the engine reaches, so the cone can never bring them round. A whole shift to the gear for this speed instead.
          this.start(Phase.out, this.gearForSpeed(Math.abs(truck.speed), d.throttle, Assists.selector(d) || 1))
          break
        }
        if (!box.split.shifting && box.split.actual !== s[SPLIT_A]) {
          s[THROTTLE] = zeroTorqueThrottle(rpm)
        } else if (box.split.shifting) {
          if (want < ENGINE.idleRpm + 100 || s[CLUTCH_A] >= CLUTCH_DOWN) {
            // Too slow for the revs to come down to it (the idle governor holds them up): the clutch down, so the cone has
            // only the shafts to bring round, as a driver would.
            s[CLUTCH_A] = CLUTCH_DOWN
            s[THROTTLE] = 0
          } else this.matchRevs(rpm, want)
        } else {
          this.endShift()
          s[SINCE] = 0
          // The clutch was down for it: let it in again as from rest.
          if (s[CLUTCH_A] >= CLUTCH_DOWN) s[LAUNCH] = Launch.open
        }
        break
      }
    }
  }

  /**
   * Automatic, matching in neutral: a target whose revs the engine cannot reach (past the governor's cut: the truck ran on
   * down a hill while out of gear; or below idle while still rolling) is given up for the gear for this speed, so the box
   * is never left in neutral matching for ever (phase 12: on the switchbacks down it coasted 580 m in neutral). True when
   * the target changed.
   */
  private retarget(d: Controls, truck: Truck, target: number, want: number) {
    if (d.assist !== Assist.automatic || target <= 0) return false
    const speed = Math.abs(truck.speed)
    if (want <= REACH_RPM && (want >= ENGINE.idleRpm + 100 || speed < 1.5)) return false
    const g = this.gearForSpeed(speed, d.throttle, Assists.selector(d) || 1)
    if (g === target) return false
    const s = this.s
    s[TARGET] = g
    const gs = selection(g)
    s[RANGE_A] = gs.range
    s[SPLIT_A] = gs.split
    return true
  }

  /** The engine speed the target gear needs at the truck's speed now, rpm (from the gearbox's output). */
  private wantRpm(truck: Truck, gear: number) {
    return truck.gearbox.output * gearRatio(gear) * RPM
  }

  /**
   * The revs to match for a gear going in: the target's at the speed the truck will have when the teeth meet (the lever's
   * travel and the collar's, about 0.15 s, *provisional*). On a climb the truck slows while the clutch is down; matched to
   * the speed now, the teeth meet too fast and grind. Never above the speed now (phase 7: led on a hard launch, the revs
   * sat 170 rpm over the splitter's and its cone could not bring them down against the throttle holding them).
   */
  private leadRpm(truck: Truck, gear: number) {
    const v = Math.max(Math.abs(truck.speed), 1)
    // Only a truck slowing leads: one gaining speed under power stops gaining once the drive is cut for the shift.
    const lead = Math.max(-0.1, Math.min(0, (this.s[ACCEL] * Math.sign(truck.speed || 1) * 0.15) / v))
    return this.wantRpm(truck, gear) * (1 + lead)
  }

  /** The accelerator that brings the engine onto `want` and holds it: a quick foot (waits when too fast). */
  private matchRevs(rpm: number, want: number) {
    const err = want - rpm
    this.s[THROTTLE] = err < -MATCH_RPM ? 0 : clamp01(zeroTorqueThrottle(rpm) + 0.004 * err)
    // Far too fast (an upshift): the exhaust brake brings the revs down, as an automated box does (*provisional*: full stalk
    // beyond 250 rpm over, the exhaust flap alone beyond 80).
    this.s[BRAKE_A] = err < -250 ? 3 : err < -80 ? 1 : 0
  }

  // ---- Automatic -----------------------------------------------------------------------------------------------------

  /** The selector from the driver's lever: 1 drive, 2 drive held in low range, −1 reverse, 0 neutral. */
  static selector(d: Controls) {
    if (d.leverY > 0.5 && d.leverX > -0.5) return 1
    if (d.leverY > 0.5 && d.leverX <= -0.5) return -1
    if (d.leverY < -0.5 && d.leverX <= -0.5) return 2
    if (d.leverY < -0.5) return 1
    return 0
  }

  private automatic(h: number, d: Controls, truck: Truck) {
    const s = this.s
    const box = truck.gearbox
    const e = truck.engine
    const sel = Assists.selector(d)
    const speed = truck.speed
    const rpm = e.rpm
    const gear = box.gear
    const pressed = d.autoShift !== s[LAST_AUTO] ? d.autoShift : 0
    s[LAST_AUTO] = d.autoShift
    if (s[PHASE] !== Phase.idle && s[PHASE] !== Phase.release) {
      this.shift(h, d, truck)
      return
    }
    if (!e.running) return
    // Neutral asked.
    if (sel === 0) {
      if (!box.neutral) this.start(Math.abs(speed) < 0.4 ? Phase.standstill : Phase.out, 0)
      return
    }
    const forward = sel > 0
    const atRest = Math.abs(speed) < 0.6
    // Not in a gear of the right way (or at rest with the wrong one, or none): the starting gear, at rest.
    const wrongWay = gear !== 0 && (gear > 0) !== forward
    if (gear === 0 && box.neutral && !box.range.shifting && !box.split.shifting) {
      const start = this.startGear(truck, sel)
      if (atRest) this.start(Phase.standstill, start)
      else {
        // Rolling in neutral: the gear for this speed.
        this.start(Phase.out, this.gearForSpeed(Math.abs(speed), d.throttle, sel))
      }
      return
    }
    if (wrongWay) {
      if (atRest) this.start(Phase.standstill, this.startGear(truck, sel))
      return
    }
    if (gear === 0) return
    // Slowing to a stop: the starting gear ready for the next pull-away.
    if (atRest && s[LAUNCH] === Launch.open && gear !== this.startGear(truck, sel) && s[SINCE] > SHIFT_GAP && d.brake > 0.05) {
      this.start(Phase.standstill, this.startGear(truck, sel))
      return
    }
    if (s[LAUNCH] !== Launch.locked) return
    const top = sel === 2 ? 10 : AUTO_TOP
    const bottom = forward ? 1 : -4
    const thr = d.throttle
    const a = Math.abs(gear)
    let next = 0
    if (pressed !== 0) {
      const g = forward ? a + pressed : -(a + pressed)
      if (Math.abs(g) >= 1 && Math.abs(g) <= (forward ? top : 4)) next = g
    } else if (forward && s[SINCE] > SHIFT_GAP) {
      const hold = d.autoHold > 0.5
      const up = 1250 + 500 * thr
      const down = thr > 0.2 ? 850 + 250 * thr : 750
      if (rpm > (hold ? 2050 : up) && a < top) next = this.upGear(truck, a, thr, top)
      else if (rpm < (hold ? 700 : down) && a > 1) next = this.downGear(truck, a, thr)
    }
    if (next !== 0 && next !== gear && Math.abs(next) >= Math.abs(bottom) - 3) {
      const split = selection(next), now = selection(gear)
      if (split.main === now.main && split.range === now.range) {
        s[SPLIT_A] = split.split
        s[TARGET] = next
        this.begin(Phase.split, 0)
      } else this.start(Phase.out, next)
    }
  }

  private start(phase: number, target: number) {
    const s = this.s
    s[TARGET] = target
    s[PHASE] = phase
    s[TIMER] = 0
    if (target !== 0) {
      const sel = selection(target)
      if (phase === Phase.standstill) { s[RANGE_A] = sel.range; s[SPLIT_A] = sel.split }
    }
  }

  /**
   * The starting gear by load and slope: the highest (up to `START_MOST`, in low range) whose force at half the engine's
   * plateau torque is twice what the slope and rolling ask. Reverse: R low lo; L held: gear 1.
   */
  startGear(truck: Truck, sel: number) {
    if (sel < 0) return -1
    if (sel === 2) return 1
    const ch = truck.chassis
    // The slope along the heading: the frame's forward axis's rise.
    const rise = ch.R[8]
    const need = ch.mass * G * (Math.max(0, rise) + 0.012)
    let best = 1
    for (let g = 1; g <= START_MOST; g++) if (wheelForce(g, 0.5 * fullTorque(1200)) >= 2 * need) best = g
    return best
  }

  /** The gear for a rolling speed: the highest with the engine above its shifting-down revs. */
  private gearForSpeed(speed: number, thr: number, sel: number) {
    const top = sel === 2 ? 10 : AUTO_TOP
    let best = 1
    for (let g = 1; g <= top; g++) if (rpmAt(g, speed) >= 1000 + 300 * thr) best = g
    return best
  }

  /**
   * Up: the highest gear up to four above with the engine still above 1,000 to 1,350 rpm after it (by the accelerator) and
   * enough force there for the slope and the truck's acceleration now.
   */
  private upGear(truck: Truck, a: number, thr: number, top: number) {
    const speed = Math.abs(truck.speed)
    const e = truck.engine
    // What the truck asks now: the engine's force less what goes into accelerating it.
    const need = Math.max(0, wheelForce(a, Math.max(0, e.torque)) - truck.chassis.mass * this.s[ACCEL])
    // Speed lost while the box is in neutral: the climb's drag for the shift's time (out, the revs down at about 1,500 rpm/s
    // with the exhaust brake, in) (*provisional*). The drag is at least the slope's and the tyres' own: out of gear the truck
    // slows by that whatever it was doing in gear (phase 12: just after a shift, still gaining speed, `need` was small and a
    // 4 to 5 on a 13 % climb stopped the truck).
    const drag = Math.max(need / truck.chassis.mass, G * (Math.max(0, truck.chassis.R[8]) + 0.012))
    let best = 0
    const now = selection(a)
    for (let g = a + 1; g <= Math.min(top, a + 4); g++) {
      // A split alone is a short torque break, not a neutral (*provisional*, phase 12: on a 7 % climb the whole shift's
      // time held Automatic in gear 3 at the governor, every upshift seeming to land below its revs).
      const sg = selection(g)
      const split = sg.main === now.main && sg.range === now.range
      const rg = rpmAt(g, speed)
      // A whole shift: the new gear's revs fall as the truck slows. Close to them the exhaust brake is off and the engine
      // falls on its friction alone; slower than the target, the revs never meet it and the truck stops in neutral (phase
      // 12, a 4 to 5 on a 10 % climb at 10 km/h).
      if (!split && (drag / Math.max(speed, 0.5)) * rg > 0.9 * REV_FALL) break
      const shiftTime = split ? SPLIT_TIME : 0.7 + Math.max(0, e.rpm - rg) / 1500
      const r = rpmAt(g, Math.max(0, speed - drag * shiftTime))
      // On the governor the truck can go no faster in this gear: any gear up with the force for the slope is better, so
      // the floor drops to 1,100 rpm (*provisional*, phase 12: held in gear 4 at 10 km/h up the switchbacks).
      if (r < (e.rpm > ENGINE.governorStart ? 1100 : 1000 + 350 * thr)) break
      if (wheelForce(g, fullTorque(r)) < 1.25 * need && thr > 0.3) break
      best = g
    }
    return best
  }

  /** Down: the highest gear below that puts the engine at 1,200 to 1,500 rpm (by the accelerator), at most 1,900. */
  private downGear(truck: Truck, a: number, thr: number) {
    const speed = Math.abs(truck.speed)
    let best = 0
    for (let g = a - 1; g >= 1; g--) {
      const r = rpmAt(g, speed)
      if (r > 1900) break
      best = g
      if (r >= 1200 + 300 * thr) break
    }
    return best
  }
}
