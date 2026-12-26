/**
 * Scripted drivers for the gearbox bench (phase 2). They work only the Controls a real driver has: pedals, the lever
 * (where the hand pulls it), the range switch and the splitter button; the gearbox decides what happens.
 *
 * Each move is a generator: one `yield` per bench step. The good driver double clutches, float shifts, splits, changes
 * range and skips, timing the clutch and lever to the revs as a skilled driver watching the rev counter does. The clumsy
 * one makes the classic mistakes on purpose (`Mistakes`). Every shift is logged with its times, knocks and refusals.
 */

import { GEARBOX } from '../../src/spec.ts'
import { frictionTorque, indicatedTorque } from '../../src/sim/engine.ts'
import { GearEvent, RANGE_RATIO, SPLIT_RATIO, mainRatio } from '../../src/sim/gearbox.ts'
import { selection, slotTarget } from '../../src/sim/shifter.ts'
import { RPM } from '../../src/sim/table.ts'
import type { Geartrain } from './lib/geartrain.ts'
import { Recorder } from './lib/record.ts'

export type Move = Generator<void, void, void>

/** What a driver needs of a rig: the gearbox bench (lib/geartrain.ts) or the whole driveline's (lib/driverig.ts). */
export type ShiftRig = Pick<Geartrain, 'controls' | 'gearbox' | 'shifter' | 'step' | 'time' | 'rpm' | 'inputRpm' | 'mainRpm' | 'outputRpm' | 'speedKmh'>

export interface ShiftLog {
  kind: 'double clutch' | 'float' | 'split' | 'pull away'
  from: number
  to: number
  /** When the move started, and when the old gear came out and the new one went in (s, bench time); NaN if not. */
  start: number
  out: number
  in: number
  /** When the move finished (the clutch up, driving again). */
  end: number
  /** The range's and the splitter's own shift: from leaving to going in, s (NaN if they did not move). */
  rangeTime: number
  splitTime: number
  knocks: number
  refusals: number
  stuck: number
  /** The new gear is in and driving. */
  ok: boolean
}

/** What the clumsy driver gets wrong. */
export interface Mistakes {
  /** Upshift: lever in at once, not waiting for the revs to fall. */
  noWait?: boolean
  /** Downshift: no blip, and the clutch kept down through neutral (a single-clutch shift). */
  noBlip?: boolean
  /** Pull the lever out with the accelerator still down and the clutch up. */
  pullUnderLoad?: boolean
}

const CLUTCH_DOWN = 0.9 // past the bite, short of the clutch brake
const COLUMNS = ['t', 'rpm', 'input', 'mainshaft', 'output', 'gear', 'match', 'throttle', 'clutch', 'kmh', 'event'] as const

export class Driver {
  readonly rig: ShiftRig
  readonly log: ShiftLog[] = []
  readonly rec = new Recorder([...COLUMNS])
  /** Record every this many seconds (0: no recording). */
  every: number
  private next = 0
  private current: ShiftLog | null = null

  constructor(rig: ShiftRig, every = 0.002) {
    this.rig = rig
    this.every = every
  }

  /** Runs a move to its end (or `limit` s), stepping the bench. */
  run(move: Move, limit = 600) {
    const end = this.rig.time + limit
    for (;;) {
      const r = move.next()
      if (r.done || this.rig.time >= end) return
      this.rig.step()
      this.observe()
    }
  }

  private observe() {
    const rig = this.rig
    const box = rig.gearbox
    const ev = box.event
    const log = this.current
    if (log) {
      if (ev === GearEvent.knock) log.knocks++
      if (ev === GearEvent.refused) log.refusals++
      if (ev === GearEvent.stuck) log.stuck++
      if (ev === GearEvent.collarOut && Number.isNaN(log.out)) log.out = rig.time
      if (Number.isNaN(log.out) && box.gear === 0 && log.from !== 0) log.out = rig.time
    }
    if (this.every > 0 && rig.time >= this.next - 1e-9) {
      this.next += this.every
      const c = rig.controls
      this.rec.push(rig.time, rig.rpm, rig.inputRpm, rig.mainRpm, rig.outputRpm, box.gear, box.match, c.throttle, c.clutch, rig.speedKmh, ev)
    }
  }

  // ---- Small moves --------------------------------------------------------------------------------------------------

  *wait(seconds: number): Move {
    const end = this.rig.time + seconds
    while (this.rig.time < end - 1e-12) yield
  }

  *until(cond: () => boolean, timeout = 5): Move {
    const end = this.rig.time + timeout
    while (!cond() && this.rig.time < end) yield
  }

  /** Moves a pedal to a value over `seconds`. */
  *pedal(which: 'clutch' | 'throttle' | 'brake', to: number, seconds: number): Move {
    const c = this.rig.controls
    const from = c[which]
    const t0 = this.rig.time
    while (this.rig.time - t0 < seconds) {
      c[which] = from + ((to - from) * (this.rig.time - t0)) / seconds
      yield
    }
    c[which] = to
  }

  /** The hand pulls the lever to a main gear's slot (0: the neutral rail, in the plane it is in). */
  hand(gear: number) {
    const c = this.rig.controls
    if (gear === 0) {
      c.leverX = Math.round(this.rig.shifter.x)
      c.leverY = 0
    } else {
      const t = slotTarget(gear)
      c.leverX = t.x
      c.leverY = t.y
    }
    c.leverForce = 1
  }

  /** The input shaft speed the new gear needs now (from the output), rpm. */
  targetRpm(gear: number) {
    const sel = selection(gear)
    const box = this.rig.gearbox
    return box.output * SPLIT_RATIO[sel.split] * RANGE_RATIO[sel.range] * mainRatio(sel.main) * RPM
  }

  /** The accelerator that makes the engine push nothing at its rpm (floating). */
  zeroTorqueThrottle() {
    const rpm = this.rig.rpm
    const share = frictionTorque(rpm) / indicatedTorque(rpm)
    return Math.pow(share, 1 / 1.3)
  }

  /** One step of holding the engine at an rpm with the accelerator (a quick foot). */
  holdRpm(target: number) {
    const err = target - this.rig.rpm
    this.rig.controls.throttle = Math.min(1, Math.max(0, this.zeroTorqueThrottle() + 0.004 * err))
  }

  private begin(kind: ShiftLog['kind'], to: number) {
    const log: ShiftLog = {
      kind, from: this.rig.gearbox.gear, to, start: this.rig.time, out: NaN, in: NaN, end: NaN, rangeTime: NaN, splitTime: NaN,
      knocks: 0, refusals: 0, stuck: 0, ok: false,
    }
    this.log.push(log)
    this.current = log
    return log
  }

  private end(log: ShiftLog) {
    log.end = this.rig.time
    log.ok = this.rig.gearbox.gear === log.to
    this.current = null
  }

  /** Waits (yielding) for the range and splitter to finish any shift, timing each. */
  private *sections(log: ShiftLog): Move {
    const box = this.rig.gearbox
    let rangeFrom = NaN, splitFrom = NaN
    const t = () => this.rig.time
    for (let k = 0; k < 4000 * 3; k++) {
      if (box.range.shifting && Number.isNaN(rangeFrom)) rangeFrom = t() - box.range.timer
      if (box.split.shifting && Number.isNaN(splitFrom)) splitFrom = t() - box.split.timer
      if (!Number.isNaN(rangeFrom) && !box.range.shifting && Number.isNaN(log.rangeTime)) log.rangeTime = t() - rangeFrom
      if (!Number.isNaN(splitFrom) && !box.split.shifting && Number.isNaN(log.splitTime)) log.splitTime = t() - splitFrom
      const rangeDone = box.range.actual === this.rig.controls.range && !box.range.shifting
      const splitDone = box.split.actual === this.rig.controls.split && !box.split.shifting
      if (rangeDone && splitDone) return
      yield
    }
  }

  // ---- Shifts ----------------------------------------------------------------------------------------------------------

  /** At a standstill in neutral: clutch to the floor (the clutch brake stops the shafts), lever in, clutch up with a little accelerator. */
  *pullAway(gear: number, throttle = 0.25): Move {
    const rig = this.rig
    const c = rig.controls
    const log = this.begin('pull away', gear)
    const sel = selection(gear)
    c.range = sel.range
    c.split = sel.split
    yield* this.pedal('clutch', 1, 0.2)
    yield* this.until(() => Math.abs(rig.inputRpm) < 20, 3)
    yield* this.sections(log)
    this.hand(sel.main)
    yield* this.until(() => rig.gearbox.main.engaged, 2)
    log.in = rig.time
    c.leverForce = 0
    // Up to the bite quickly, then slowly through it with a little accelerator.
    yield* this.pedal('clutch', 0.7, 0.3)
    c.throttle = throttle
    yield* this.pedal('clutch', 0, 2.5)
    this.end(log)
  }

  /**
   * A main box shift with a double clutch (any gear to any gear: skips too): clutch down, lever to neutral, clutch up,
   * the revs brought to the new gear's speed (waiting on the way up, blipping on the way down), clutch down, lever in,
   * clutch up. Range and split are preselected at the start; the range shifts as the lever crosses neutral.
   */
  *doubleClutch(to: number, oops: Mistakes = {}, throttleAfter = 1): Move {
    const rig = this.rig
    const c = rig.controls
    const box = rig.gearbox
    const log = this.begin('double clutch', to)
    const sel = selection(to)
    // The range switch is flicked before the lever moves (it waits for neutral); the splitter button pressed once in
    // neutral, so the splitter does not leave with the main collar still in.
    c.range = sel.range
    if (oops.pullUnderLoad) {
      // Pulls the lever with the accelerator down and the clutch up.
      this.hand(0)
      yield* this.wait(0.4)
    }
    c.throttle = 0
    yield* this.pedal('clutch', CLUTCH_DOWN, 0.12)
    this.hand(0)
    yield* this.until(() => box.neutral, 1)
    c.split = sel.split
    if (!oops.noBlip) yield* this.pedal('clutch', 0, 0.12)
    yield* this.sections(log)
    const up = this.targetRpm(to) < rig.rpm
    if (!oops.noWait && !oops.noBlip) {
      if (up) {
        // Wait for the revs to fall to the new gear's, pressing the clutch just before (it takes a moment to clear).
        let last = rig.rpm, lastT = rig.time
        let rate = 0
        yield* this.until(() => {
          // rpm/s over the rig's own step (the gearbox bench's 1/4000 s, the whole truck's 1/1000 s).
          rate = (last - rig.rpm) / Math.max(1e-6, rig.time - lastT)
          lastT = rig.time
          last = rig.rpm
          return rig.rpm - this.targetRpm(to) <= 10 + Math.max(0, rate) * 0.02
        }, 4)
      } else {
        // Blip: up past the new gear's speed, then let the revs fall onto it.
        c.throttle = 1
        yield* this.until(() => rig.rpm >= this.targetRpm(to) + 60, 2)
        c.throttle = 0
        let last = rig.rpm, lastT = rig.time
        let rate = 0
        yield* this.until(() => {
          // rpm/s over the rig's own step (the gearbox bench's 1/4000 s, the whole truck's 1/1000 s).
          rate = (last - rig.rpm) / Math.max(1e-6, rig.time - lastT)
          lastT = rig.time
          last = rig.rpm
          return rig.rpm - this.targetRpm(to) <= 10 + Math.max(0, rate) * 0.02
        }, 2)
      }
    }
    yield* this.pedal('clutch', CLUTCH_DOWN, 0.08)
    this.hand(sel.main)
    yield* this.until(() => box.main.engaged || box.event === GearEvent.refused, 1.5)
    if (box.main.engaged) log.in = rig.time
    c.leverForce = 0
    yield* this.pedal('clutch', 0, 0.3)
    if (box.main.engaged) c.throttle = throttleAfter
    this.end(log)
  }

  /** Float shift: no clutch. Ease to zero torque, lever to neutral, match the revs with the accelerator, lever in. */
  *float(to: number, throttleAfter = 1): Move {
    const rig = this.rig
    const c = rig.controls
    const box = rig.gearbox
    const log = this.begin('float', to)
    const sel = selection(to)
    c.range = sel.range
    c.split = sel.split
    // Ease off over a moment to where the engine pushes nothing, and pull out as the torque passes.
    const from = c.throttle
    for (let k = 0; k < 600; k++) {
      c.throttle = from + (this.zeroTorqueThrottle() - from) * Math.min(1, k / 400)
      if (k === 200) this.hand(0)
      if (box.neutral) break
      yield
    }
    this.hand(0)
    yield* this.until(() => {
      c.throttle = this.zeroTorqueThrottle()
      return box.neutral
    }, 1)
    yield* this.sections(log)
    // Bring the engine onto the new gear's speed and hold it there while the lever goes in.
    yield* this.until(() => {
      this.holdRpm(this.targetRpm(to))
      return Math.abs(rig.rpm - this.targetRpm(to)) < 15
    }, 3)
    this.hand(sel.main)
    yield* this.until(() => {
      this.holdRpm(this.targetRpm(to))
      return box.main.engaged || box.event === GearEvent.refused
    }, 1.5)
    if (box.main.engaged) log.in = rig.time
    c.leverForce = 0
    c.throttle = throttleAfter
    this.end(log)
  }

  /**
   * A split: button, lift (through zero torque), the splitter goes over. On the way down the accelerator brings the
   * engine up onto the new speed. On the way up, with `brake` the driver leaves the engine brake on through the shift
   * (it bites only once the splitter is out: accelerator off, clutch up) to bring the revs down quickly, then holds them
   * on the new speed; without it the revs fall on friction alone.
   */
  *split(to: number, throttleAfter = 1, brake = true): Move {
    const rig = this.rig
    const c = rig.controls
    const box = rig.gearbox
    const log = this.begin('split', to)
    const sel = selection(to)
    const up = sel.split > c.split
    c.split = sel.split
    // Lift over about 0.1 s (the torque passes zero and the splitter leaves), then off (up) or onto the new speed (down).
    yield* this.pedal('throttle', up ? 0 : this.zeroTorqueThrottle(), 0.1)
    yield* this.until(() => {
      if (!up) this.holdRpm(this.targetRpm(to))
      return box.split.shifting || box.split.actual === sel.split
    }, 1)
    log.out = rig.time - box.split.timer
    let braking = up && brake
    yield* this.until(() => {
      if (braking && rig.rpm > this.targetRpm(to) + 25) {
        c.engineBrake = 3
        c.throttle = 0
      } else {
        braking = false
        c.engineBrake = 0
        if (!up || brake) this.holdRpm(this.targetRpm(to))
        else c.throttle = 0
      }
      return !box.split.shifting
    }, 2)
    c.engineBrake = 0
    log.in = rig.time
    log.splitTime = log.in - log.out
    c.throttle = throttleAfter
    this.end(log)
  }

  /** Drives on at an accelerator until the engine reaches an rpm (or `timeout`). */
  *accelerate(throttle: number, rpm: number, timeout = 30): Move {
    this.rig.controls.throttle = throttle
    yield* this.until(() => this.rig.rpm >= rpm, timeout)
  }

  /** Slows on the service brakes with the accelerator off until the engine falls to an rpm. */
  *slow(brake: number, rpm: number, timeout = 30): Move {
    const c = this.rig.controls
    c.throttle = 0
    c.brake = brake
    yield* this.until(() => this.rig.rpm <= rpm, timeout)
    c.brake = 0
  }

  /** The whole box: from a standstill up through gears 1 to 18, then back down to 1, every shift its natural kind. */
  *allGears(upRpm = 1500, downRpm = 1050): Move {
    yield* this.pullAway(1)
    for (let g = 2; g <= 18; g++) {
      yield* this.accelerate(1, upRpm, 60)
      yield* this.shiftTo(g)
    }
    yield* this.wait(1)
    for (let g = 17; g >= 1; g--) {
      yield* this.slow(g > 10 ? 12000 : 6000, downRpm, 60)
      yield* this.shiftTo(g, 0)
    }
    this.rig.controls.throttle = 0
    yield* this.wait(1)
  }

  /** The natural shift from the current gear to the next: a split when only the splitter changes, else a double clutch. */
  *shiftTo(to: number, throttleAfter = 1): Move {
    const a = selection(this.rig.gearbox.gear)
    const b = selection(to)
    if (a.main === b.main && a.range === b.range) yield* this.split(to, throttleAfter)
    else yield* this.doubleClutch(to, {}, throttleAfter)
  }
}

/** Seconds from the old gear out to the new gear in. */
export function gapTime(l: ShiftLog) {
  return l.in - l.out
}

export { GEARBOX }
