/**
 * The truck's watchdog (phase 7): looks at the simulation after each body step and says when something happens that never
 * should. A copy of task 10's (models/vehicles/aster-a1/src/sim/watchdog.ts) with its rules, for the truck: **shared at the
 * join (TRUCK.md phase 5)**. The fuzz driver (tests/bench/fuzz.ts) counts what it finds. No 3D code; nothing allocated unless
 * something is found.
 *
 * - **fall**: a wheel's centre, or a point of the body, an axle or a bogie beam (the chassis's `deepestGround`), more than
 *   `FALL_DEPTH` under the ground for longer than `FALL_TIME`: the truck has gone through what it stands on.
 * - **launch**: the truck has gained more than lifting it `LAUNCH_LIFT` (with its mass now) in `LAUNCH_WINDOW` beyond what its
 *   engine (and starter) gave it. Counted: the frame's motion and spin with the whole mass, its height, the wheels' and the
 *   engine's spin. What the springs and tyres give back is not counted, and is well under the limit.
 * - **solid**: a point of the body, an axle or a beam more than `FALL_DEPTH` inside a solid (a wall, a block, a tree) for
 *   longer than `FALL_TIME` (phase 7: the truck's own rule, not in the car's). Not a fall: the solid is not what the truck
 *   stands on; the truck pushing hard into it with its contact's give.
 * - **nan**: a number anywhere in the truck's state is not finite.
 * - **reset**: the simulation put the truck somewhere by itself: back from the sea, or set upright after tipping over.
 * - **rescue**: the chassis's contact rule pushed a point out of the ground or a solid from too deep (chassis.ts): never
 *   expected (phase 6's benches have none).
 *
 * Figures *provisional* (phase 7): the car's 0.3 m for 50 ms; for a launch the car's rule "lifted half a metre" with the
 * truck's mass now (empty 14.2 t: 70 kJ; laden 30.2 t: 148 kJ) in 0.5 s, energy sampled every 10 ms.
 */

import type { Ground } from '../../../aster-a1/src/world/ground.ts'
import { ENGINE, G, TYRE } from '../spec.ts'
import { BODY_STEP, WHEELS } from './contracts.ts'
import type { Truck } from './truck.ts'

export const FALL_DEPTH = 0.3
export const FALL_TIME = 0.05
/** A launch: more than the energy of lifting the whole truck (its mass now, with the ballast) this high, m. */
export const LAUNCH_LIFT = 0.5
export const LAUNCH_WINDOW = 0.5
/** The energy is sampled this often, s. */
const SAMPLE = 0.01
/** The same kind of event is not raised again within this, s (a fall is one event however long it lasts). */
const QUIET = 2
const RING = 128

export type WatchKind = 'fall' | 'launch' | 'nan' | 'reset' | 'rescue' | 'solid'
export interface WatchEvent {
  kind: WatchKind
  /** Simulated time, s, and where the truck was (world). */
  time: number
  x: number
  y: number
  z: number
  /** fall: how deep, m; launch: the energy gained beyond the engine's, J; reset: 1 sea, 2 set upright; rescue: how many. */
  value: number
  what: string
  speedKmh: number
}

export class Watchdog {
  readonly truck: Truck
  readonly events: WatchEvent[] = []
  readonly counts: Record<WatchKind, number> = { fall: 0, launch: 0, nan: 0, reset: 0, rescue: 0, solid: 0 }
  private under = 0
  private inSolid = 0
  /** The most any point was inside a solid, m, and where (x, y). */
  solidMost = 0
  readonly solidAt = [0, 0]
  private underWhat = ''
  private deepest = 0
  private readonly last: Record<WatchKind, number> = { fall: -Infinity, launch: -Infinity, nan: -Infinity, reset: -Infinity, rescue: -Infinity, solid: -Infinity }
  private readonly t = new Float64Array(RING)
  private readonly e = new Float64Array(RING)
  private readonly w = new Float64Array(RING)
  private head = 0
  private filled = 0
  private work = 0
  private sinceSample = 0
  private resets = 0
  private rescues = 0
  private wasRighting = false
  private readonly p = new Float64Array(3)

  constructor(truck: Truck) {
    this.truck = truck
    this.sync()
  }

  /** After the caller puts the truck somewhere itself (`reset`, `restore`): start again from here. */
  sync() {
    const t = this.truck
    this.resets = t.seaResets + t.rightings
    this.rescues = t.chassis.rescues
    this.wasRighting = t.isRighting
    this.filled = 0
    this.under = 0
  }

  /** The truck's mechanical energy now, J. */
  energy() {
    const ch = this.truck.chassis
    const v = ch.vel, o = ch.omega, I = ch.inertia
    let e = 0.5 * ch.mass * (v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    e += 0.5 * (I[0] * o[0] * o[0] + I[1] * o[1] * o[1] + I[2] * o[2] * o[2])
    e += ch.mass * G * ch.pos[2]
    for (let i = 0; i < WHEELS; i++) e += 0.5 * TYRE.wheelInertia * ch.wheelSpeed[i] * ch.wheelSpeed[i]
    const w = this.truck.engine.omega
    return e + 0.5 * ENGINE.inertia * w * w
  }

  /** Looks at the simulation as it is now; returns how many events were raised. Call after each `truck.step`. */
  check(ground: Ground): number {
    const t = this.truck
    const ch = t.chassis
    const before = this.events.length
    // NaN first, anywhere in the state: nothing else means anything then.
    const b = t.buffer
    let finite = true
    for (let k = 0; k < b.length; k++) if (!Number.isFinite(b[k])) { finite = false; break }
    if (!finite) {
      this.raise('nan', 0, 'state')
      this.filled = 0
      return this.events.length - before
    }
    for (const ev of t.events) this.raise('reset', ev.kind === 'sea' ? 1 : 2, ev.kind, true)
    if (ch.rescues !== this.rescues) {
      this.raise('rescue', ch.rescues - this.rescues, 'contact rule', true)
      this.rescues = ch.rescues
    }
    const resets = t.seaResets + t.rightings
    const jumped = resets !== this.resets || t.isRighting || this.wasRighting
    this.resets = resets
    this.wasRighting = t.isRighting
    if (jumped) {
      this.filled = 0
      this.under = 0
      this.inSolid = 0
    } else this.fallCheck(ground)
    this.launchCheck(jumped)
    return this.events.length - before
  }

  private fallCheck(ground: Ground) {
    const ch = this.truck.chassis
    let deepest = ch.deepestGround
    let what = 'body, axle or beam'
    for (let i = 0; i < WHEELS; i++) {
      ch.wheelPlace(i, this.p)
      const d = ground.height(this.p[0], this.p[1]) - this.p[2]
      if (d > deepest) { deepest = d; what = `wheel ${i}` }
    }
    this.deepest = deepest
    if (deepest > FALL_DEPTH) {
      if (this.under === 0) this.underWhat = what
      this.under += BODY_STEP
      if (this.under > FALL_TIME) this.raise('fall', deepest, this.underWhat)
    } else this.under = 0
    const inside = ch.deepestSolid
    if (inside > this.solidMost) { this.solidMost = inside; this.solidAt[0] = ch.pos[0]; this.solidAt[1] = ch.pos[1] }
    if (inside > FALL_DEPTH) {
      this.inSolid += BODY_STEP
      if (this.inSolid > FALL_TIME) this.raise('solid', inside, 'body, axle or beam in a solid')
    } else this.inSolid = 0
  }

  private launchCheck(jumped: boolean) {
    const t = this.truck
    const e = t.engine
    // What the engine gave: combustion and the starter (the net torque with friction and the engine brake put back).
    this.work += Math.max(0, (e.torque + e.friction + e.brakeTorque) * e.omega) * BODY_STEP
    this.sinceSample += BODY_STEP
    if (this.sinceSample < SAMPLE - 1e-9 && !jumped) return
    this.sinceSample = 0
    const now = t.time
    const en = this.energy()
    const h = this.head
    this.t[h] = now
    this.e[h] = en
    this.w[h] = this.work
    this.head = (h + 1) % RING
    this.filled = Math.min(RING, this.filled + 1)
    if (jumped) return
    let gain = 0
    for (let k = 1; k < this.filled; k++) {
      const j = (h - k + RING) % RING
      if (now - this.t[j] > LAUNCH_WINDOW) break
      gain = Math.max(gain, en - this.e[j] - (this.work - this.w[j]))
    }
    if (gain > t.chassis.mass * G * LAUNCH_LIFT) this.raise('launch', gain, `rising at ${t.chassis.vel[2].toFixed(1)} m/s`)
  }

  /** The deepest point under the ground at the last check, m. */
  get depth() { return this.deepest }

  private raise(kind: WatchKind, value: number, what: string, always = false) {
    const t = this.truck
    if (!always && t.time - this.last[kind] < QUIET) {
      this.last[kind] = t.time
      return
    }
    this.last[kind] = t.time
    this.counts[kind]++
    const p = t.chassis.pos
    this.events.push({ kind, time: t.time, x: p[0], y: p[1], z: p[2], value, what, speedKmh: t.speedKmh })
  }
}
