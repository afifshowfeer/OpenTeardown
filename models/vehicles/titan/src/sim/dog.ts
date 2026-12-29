/**
 * The gearbox's collars (TRUCK.md 3.3).
 *
 * **Dog** (the main box): a sliding collar with teeth, pushed by the lever towards a gear wheel. It has four phases: out,
 * moving (travelling to the teeth), grinding, engaged.
 * - Going in, at the teeth it compares the speeds across them (`delta`, rpm): under `clean` it slides in; up to `grind` it
 *   grinds (each knock, every `knockEvery` s, the teeth's tips bring the speeds `knock` of the way closer; the gearbox applies
 *   the impulse); beyond that it refuses and is pushed back out. After a refusal it will not try the same gear again until
 *   the lever has been back to neutral. The window has `hysteresis` so a grind at the edge does not flicker into refusals.
 * - A gear the gearbox's rules forbid (the range interlock, L in high range, reverse on the move) is blocked: the lever is
 *   held at the gate and the collar goes in once the block lifts.
 * - Worn teeth (`narrow`, gearbox.ts) go in and grind within narrower windows.
 * - With a synchroniser (`syncFor`, the help level Realistic only) it never grinds: held at the teeth while the gearbox's cone brings
 *   the speeds together, it slides in within `synchro.window`, and is refused if that takes longer than `syncFor`.
 * - Coming out, the teeth hold while they carry more than `hold` N·m (at the input): "stuck in gear".
 *
 * **Synchronised collar** (the range and the splitter): pushed by air when it may move (no torque through it, enough air).
 * It leaves its gear, a cone drags the parts behind it towards the new gear's speed for at least `time` s, and it goes in
 * when the speeds are within the blocker ring's `cone.window`. The gearbox applies the cone's torque.
 *
 * State lives in the truck's buffer (contracts.ts). No allocation.
 */

import { GEARBOX } from '../spec.ts'
import type { StateLayout, StateSlice } from './contracts.ts'

export const DogPhase = { out: 0, moving: 1, grinding: 2, engaged: 3 } as const

/** What a collar did this step. */
export const CollarAction = {
  none: 0,
  /** Went in (a clunk). */
  engaged: 1,
  /** Came out. */
  released: 2,
  /** A grinding knock: the gearbox applies the impulse. */
  knock: 3,
  /** Pushed back out: the speeds were too far apart. */
  refused: 4,
  /** Asked out while carrying torque: held. Reported once per attempt. */
  stuck: 5,
  /** Blocked by the gearbox's rules (interlock, L in high range): reported once per attempt. */
  blocked: 6,
  /** Waiting to move (torque through it, too little air) or for the speeds: reported once per wait. */
  waiting: 7,
} as const

// Dog slots.
const PHASE = 0
const GEAR = 1
const TIMER = 2
const KNOCK = 3
/** The gear a refusal or a block was for (no new try until the lever leaves it), and how long the teeth have held a pull, s. */
const LATCH = 4
const STUCK = 5
/** Set while a block is being reported, so it is reported once per attempt. */
const BLOCK = 6
const DOG_SIZE = 7

export class Dog {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(DOG_SIZE)

  constructor(layout: StateLayout, name: string) {
    this.slice = layout.reserve(name, DOG_SIZE)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  reset() { this.s.fill(0) }

  get phase() { return this.s[PHASE] }
  /** The gear engaged, or being tried; 0 none. */
  get gear() { return this.s[GEAR] }
  get engaged() { return this.s[PHASE] === DogPhase.engaged }
  /** At the teeth of a gear, not yet in: a synchroniser's cone works here. */
  get atTeeth() { return this.s[PHASE] === DogPhase.moving && this.s[TIMER] >= GEARBOX.dog.travel }
  /** Fully out of every gear: the main box is in neutral. */
  get out() { return this.s[PHASE] === DogPhase.out }
  /** Puts it in a gear at once (a test's or a drive's start). */
  engageNow(gear: number) {
    this.s[PHASE] = gear ? DogPhase.engaged : DogPhase.out
    this.s[GEAR] = gear
  }

  /**
   * One step. `want`: the gear the lever pushes towards (0: neutral, the lever pulled out). `delta`: speed across the teeth
   * of `want`'s gear, rpm. `torque`: what the collar carries now, N·m at the input. `blocked`: the gearbox's rules forbid
   * `want` now. `syncFor`: how long a synchroniser may take, s; 0 without one. `narrow`: the share worn teeth take off the
   * windows. Returns a CollarAction.
   */
  step(h: number, want: number, delta: number, torque: number, blocked: boolean, syncFor = 0, narrow = 0): number {
    const s = this.s
    const d = GEARBOX.dog
    const clean = d.clean * (1 - narrow), grind = d.grind * (1 - narrow)
    if (s[PHASE] === DogPhase.engaged) {
      if (want === s[GEAR]) {
        s[STUCK] = 0
        return CollarAction.none
      }
      if (Math.abs(torque) > GEARBOX.holdTorque) {
        // Told once it has held a while: a moment of it, while the shafts let go, is part of a good shift.
        const before = s[STUCK]
        s[STUCK] += h
        return before < d.stuckAfter && s[STUCK] >= d.stuckAfter ? CollarAction.stuck : CollarAction.none
      }
      s[STUCK] = 0
      s[PHASE] = DogPhase.out
      s[GEAR] = 0
      return CollarAction.released
    }
    if (want !== s[GEAR] || want === 0) {
      s[PHASE] = DogPhase.out
      s[GEAR] = 0
      s[TIMER] = 0
    }
    if (want !== s[LATCH]) s[LATCH] = 0
    if (!blocked || want === 0) s[BLOCK] = 0
    if (want === 0 || s[LATCH] === want) return CollarAction.none
    // Blocked (the interlock, L in high range): the lever is held at the gate; it goes in once the block lifts.
    if (blocked) {
      if (s[BLOCK]) return CollarAction.none
      s[BLOCK] = 1
      return CollarAction.blocked
    }
    if (s[PHASE] === DogPhase.out) {
      s[PHASE] = DogPhase.moving
      s[GEAR] = want
      s[TIMER] = 0
    }
    if (s[PHASE] === DogPhase.moving) {
      s[TIMER] += h
      if (s[TIMER] < d.travel) return CollarAction.none
      if (syncFor > 0) {
        if (delta < GEARBOX.synchro.window) return this.engage()
        return s[TIMER] > syncFor ? this.refuse(want) : CollarAction.none
      }
      if (delta < clean) return this.engage()
      if (delta <= grind) {
        s[PHASE] = DogPhase.grinding
        s[KNOCK] = 0
        return CollarAction.knock
      }
      return this.refuse(want)
    }
    // Grinding.
    if (delta < clean) return this.engage()
    if (delta > grind + d.hysteresis) return this.refuse(want)
    s[KNOCK] += h
    if (s[KNOCK] >= d.knockEvery) {
      s[KNOCK] = 0
      return CollarAction.knock
    }
    return CollarAction.none
  }

  private engage() {
    this.s[PHASE] = DogPhase.engaged
    this.s[STUCK] = 0
    return CollarAction.engaged
  }

  private refuse(want: number) {
    const s = this.s
    s[PHASE] = DogPhase.out
    s[GEAR] = 0
    s[LATCH] = want
    return CollarAction.refused
  }
}

// Synchronised collar slots.
const ACTUAL = 0
const SHIFTING = 1
const TARGET = 2
const S_TIMER = 3
const WAIT = 4
const SYNC_SIZE = 5

export class SyncCollar {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SYNC_SIZE)
  readonly time: number

  /** `time`: how long the air takes to move it, s. */
  constructor(layout: StateLayout, name: string, time: number) {
    this.slice = layout.reserve(name, SYNC_SIZE)
    this.time = time
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  reset() { this.s.fill(0) }

  /** The position engaged (0 or 1), or the one it left while shifting. */
  get actual() { return this.s[ACTUAL] }
  /** Moving between its positions: nothing passes through it but the cone's drag. */
  get shifting() { return this.s[SHIFTING] > 0 }
  /** Where it is going while shifting. */
  get target() { return this.s[TARGET] }
  /** Time since it started moving, s. */
  get timer() { return this.s[S_TIMER] }
  /** Puts it in a position at once (a test's or a drive's start). */
  setNow(position: number) {
    this.s[ACTUAL] = position
    this.s[TARGET] = position
    this.s[SHIFTING] = 0
  }

  /**
   * One step. `want`: the preselected position. `mayMove`: it may leave its gear now (no torque through it, enough air).
   * `delta`: speed across the target's teeth, rpm. Returns a CollarAction (`waiting` once per wait while it may not move).
   */
  step(h: number, want: number, mayMove: boolean, delta: number): number {
    const s = this.s
    if (!s[SHIFTING]) {
      if (want === s[ACTUAL]) {
        s[WAIT] = 0
        return CollarAction.none
      }
      if (!mayMove) {
        if (s[WAIT]) return CollarAction.none
        s[WAIT] = 1
        return CollarAction.waiting
      }
      s[WAIT] = 0
      s[SHIFTING] = 1
      s[TARGET] = want
      s[S_TIMER] = 0
      return CollarAction.released
    }
    s[TARGET] = want
    s[S_TIMER] += h
    if (s[S_TIMER] >= this.time && delta < GEARBOX.cone.window) {
      s[SHIFTING] = 0
      s[ACTUAL] = want
      return CollarAction.engaged
    }
    return CollarAction.none
  }
}
