/**
 * The watchdog (task 10, phase 0; PERF_PHYSICS_REVAMP decision 3 and section 3): looks at the simulation after each update
 * and says when something happens that never should. The bug recorder saves the drive when it does; the fuzz driver
 * counts them. No 3D code, nothing allocated unless something is found.
 *
 * - **fall**: a wheel's centre or a point of the body's outline more than `FALL_DEPTH` inside the ground for longer than
 *   `FALL_TIME`: the car has gone through what it stands on. Inside is under `height()` and as far from open air sideways
 *   (`sideways`): a bumper pressed 2 mm into the face of a 0.9 m step is 2 mm in, not 0.9 m (phase 1, *provisional*
 *   2026-12-24; before, measured straight down only, a car nosed against the side of the ramp at (40, -76) was a fall).
 * - **launch**: the car has gained more than `LAUNCH_ENERGY` in `LAUNCH_WINDOW` beyond what its engine gave it. The energy
 *   counted is the body's motion and spin, its height (so a slope's or a drop's energy is its own), each corner's own
 *   motion along the body's up axis (phase 1, *provisional* 2026-12-24), and the wheels' and engine's spin. What the tyres'
 *   and springs' squeeze give back is not counted, and is well under the limit (0.6 kJ in a 31 m/s crash).
 * - **nan**: a number in the body's state is not finite.
 * - **reset**: the simulation put the car somewhere by itself: back from the sea, set upright after tipping over, or moved out
 *   of the ground or a solid by the safety net (`CONTACT.net`, task 10 phase 1).
 *
 * Figures *provisional* (2026-12-23), from section 3 of the brief: 0.3 m for 50 ms; 6 kJ (the car lifted 0.53 m) in 0.5 s.
 */

import type { TestDrive } from './testDrive.ts'
import type { Ground } from '@openteardown/drive/world/ground.ts'

export const FALL_DEPTH = 0.3
export const FALL_TIME = 0.05
export const LAUNCH_ENERGY = 6000
export const LAUNCH_WINDOW = 0.5
/** The same kind of event is not raised again within this, s (a fall is one event however long it lasts). */
const QUIET = 2

/** How far sideways from (x, y) the ground is below z (open air), in 5 cm steps up to `FALL_DEPTH`; Infinity past that. */
function sideways(ground: Ground, x: number, y: number, z: number): number {
  for (let r = 0.05; r <= FALL_DEPTH + 1e-9; r += 0.05) {
    for (let a = 0; a < 8; a++) if (ground.height(x + r * AROUND[2 * a], y + r * AROUND[2 * a + 1]) <= z) return r
  }
  return Infinity
}
const AROUND = new Float64Array(16).map((_, i) => (i % 2 ? Math.sin : Math.cos)((Math.PI / 4) * (i >> 1)))

export type WatchKind = 'fall' | 'launch' | 'nan' | 'reset'
export interface WatchEvent {
  kind: WatchKind
  /** Simulated time, s, and where the car was (build axes). */
  time: number
  x: number
  y: number
  z: number
  /** fall: how deep, m; launch: the energy gained beyond the engine's, J; reset: 1 sea, 2 set upright, 3 the safety net. */
  value: number
  /** What it was: the point that fell, how fast the car rose (m/s) for a launch, or the reset's kind. */
  what: string
  speedKmh: number
}

const J_WHEEL = 1.0
const J_ENGINE = 0.1
const G = 9.81
/** The energy kept at each check, for the window: up to 1 kHz checks over the window. */
const RING = 1024

export class Watchdog {
  readonly td: TestDrive
  readonly events: WatchEvent[] = []
  /** Counts by kind, over the whole drive. */
  readonly counts: Record<WatchKind, number> = { fall: 0, launch: 0, nan: 0, reset: 0 }
  private under = 0
  private underWhat = ''
  private deepest = 0
  private readonly last: Record<WatchKind, number> = { fall: -Infinity, launch: -Infinity, nan: -Infinity, reset: -Infinity }
  private readonly t = new Float64Array(RING)
  private readonly e = new Float64Array(RING)
  private readonly w = new Float64Array(RING)
  private head = 0
  private filled = 0
  /** The engine's work so far, J, and the drivetrain's sum of it when it was last added. */
  private work = 0
  private given = NaN
  private lastTime = 0
  private resets = 0
  private wasRighting = false
  /** The car's mass when last looked at: fuel burnt or a load changed makes the energy a new count, not a gain. */
  private mass = NaN
  private readonly cg: Float64Array

  constructor(td: TestDrive) {
    this.td = td
    this.cg = td.vehicle.cg
    this.resets = td.vehicle.resets
    this.mass = td.vehicle.mass
    this.lastTime = td.time
  }

  /** The car's mechanical energy now, J. */
  energy() {
    const v = this.td.vehicle
    const d = this.td.drivetrain
    const { pitch, yaw, roll } = v.inertia
    const o = v.omega
    let e = 0.5 * v.mass * (v.vel[0] ** 2 + v.vel[1] ** 2 + v.vel[2] ** 2)
    e += 0.5 * (pitch * o[0] * o[0] + yaw * o[1] * o[1] + roll * o[2] * o[2])
    e += v.mass * G * v.pos[2]
    // Each corner is a mass of its own along the body's up axis (vehicle.ts): its motion there is the body's plus its travel's,
    // and its height the body's plus its travel. Before (phase 1), counted as moving with the body: a car that fell 70 m off
    // the sea cliff and struck the face below nose first at 31 m/s ((-579, 380), fuzz seed 1101133930) was stopped while its
    // wheels went on into their stops, which gave their motion back to it: 9.5 kJ "gained", a launch, with all the car's
    // energy, counted whole, falling throughout.
    const R = v.R
    const vu = v.vel[0] * R[1] + v.vel[1] * R[4] + v.vel[2] * R[7]
    for (let i = 0; i < 4; i++) {
      const m = v.unsprung[i], rate = v.travelRate[i]
      e += m * rate * (vu + 0.5 * rate) + m * G * v.travel[i] * R[7]
    }
    for (let i = 0; i < 4; i++) e += 0.5 * J_WHEEL * v.wheelSpeed[i] ** 2
    e += 0.5 * J_ENGINE * d.engine * d.engine
    return e
  }

  /** Looks at the simulation as it is now; returns how many events were raised. Call after each `update`. */
  check(): number {
    const td = this.td
    const v = td.vehicle
    const before = this.events.length
    const now = td.time
    const dt = Math.max(0, now - this.lastTime)
    this.lastTime = now
    const p = v.pos
    // NaN first: nothing else means anything then.
    if (!(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]) && Number.isFinite(v.vel[0] + v.vel[1] + v.vel[2]) &&
      Number.isFinite(v.q[0] + v.q[1] + v.q[2] + v.q[3]) && Number.isFinite(v.omega[0] + v.omega[1] + v.omega[2]))) {
      this.raise('nan', 0, 'body state')
      this.filled = 0
      return this.events.length - before
    }
    // Resets the simulation made by itself (the caller's own `reset` calls are not among them: they are counted apart).
    for (const ev of td.frame.events) {
      if (ev.kind === 'sea') this.raise('reset', 1, 'sea', true)
      else if (ev.kind === 'righted') this.raise('reset', 2, 'righted', true)
      else if (ev.kind === 'rescue') this.raise('reset', 3, 'net', true)
    }
    const jumped = v.resets !== this.resets || v.isRighting || this.wasRighting || v.mass !== this.mass
    this.mass = v.mass
    this.resets = v.resets
    this.wasRighting = v.isRighting
    if (jumped) {
      // Put somewhere new: the energy starts again from here.
      this.filled = 0
      this.under = 0
    } else this.fallCheck(td.ground, dt)
    this.launchCheck(dt, jumped)
    return this.events.length - before
  }

  /** The deepest any wheel centre or body point is under the ground, m (negative when all are above). */
  private fallCheck(ground: Ground, dt: number) {
    const v = this.td.vehicle
    const R = v.R, p = v.pos, cg = this.cg
    let deepest = -Infinity
    let what = ''
    const rest = scratch
    for (let i = 0; i < 4; i++) {
      v.wheelRest(i, rest)
      const bx = rest[0] - cg[0], by = rest[1] - cg[1] + v.travel[i], bz = rest[2] - cg[2]
      const x = p[0] + R[0] * bx + R[1] * by + R[2] * bz
      const y = p[1] + R[3] * bx + R[4] * by + R[5] * bz
      const z = p[2] + R[6] * bx + R[7] * by + R[8] * bz
      let d = ground.height(x, y) - z
      if (d > FALL_DEPTH) d = Math.min(d, sideways(ground, x, y, z))
      if (d > deepest) { deepest = d; what = WHEELS[i] }
    }
    const pts = v.points
    for (let k = 0; k < pts.length; k++) {
      const q = pts[k].point
      const bx = q[0] - cg[0], by = q[1] - cg[1], bz = q[2] - cg[2]
      const x = p[0] + R[0] * bx + R[1] * by + R[2] * bz
      const y = p[1] + R[3] * bx + R[4] * by + R[5] * bz
      const z = p[2] + R[6] * bx + R[7] * by + R[8] * bz
      let d = ground.height(x, y) - z
      if (d > FALL_DEPTH) d = Math.min(d, sideways(ground, x, y, z))
      if (d > deepest) { deepest = d; what = pts[k].name }
    }
    this.deepest = deepest
    if (deepest > FALL_DEPTH) {
      if (this.under === 0) this.underWhat = what
      this.under += dt
      if (this.under > FALL_TIME) this.raise('fall', deepest, this.underWhat)
    } else this.under = 0
  }

  private launchCheck(dt: number, jumped: boolean) {
    const td = this.td
    const d = td.drivetrain
    // The engine's work since the last check: its combustion work, which is all it gives, as the drivetrain sums it each of
    // its steps. Before (task 10 phase 1), the combustion power of the frame's last step times the frame: on the rev limiter,
    // which cuts and fires about every other step, that last step was a cut one frame after frame, so the engine was counted
    // as giving nothing: a car stuck on its floor in fifth at full throttle, a front wheel spinning in the air, was seen to make
    // 6 kJ in half a second while the engine gave it 30 kJ a second (fuzz seed 1400042205, (94, 215), a launch).
    const given = d.combustionWork - this.given
    this.given = d.combustionWork
    if (given > 0) this.work += given
    const e = this.energy()
    const h = this.head
    this.t[h] = td.time
    this.e[h] = e
    this.w[h] = this.work
    this.head = (h + 1) % RING
    this.filled = Math.min(RING, this.filled + 1)
    if (jumped) return
    let gain = 0
    for (let k = 1; k < this.filled; k++) {
      const j = (h - k + RING) % RING
      if (td.time - this.t[j] > LAUNCH_WINDOW) break
      gain = Math.max(gain, e - this.e[j] - (this.work - this.w[j]))
    }
    if (gain > LAUNCH_ENERGY) this.raise('launch', gain, `rising at ${td.vehicle.vel[2].toFixed(1)} m/s`)
  }

  /** The deepest point under the ground at the last check, m. */
  get depth() {
    return this.deepest
  }

  private raise(kind: WatchKind, value: number, what: string, always = false) {
    const td = this.td
    if (!always && td.time - this.last[kind] < QUIET) {
      this.last[kind] = td.time
      return
    }
    this.last[kind] = td.time
    this.counts[kind]++
    const p = td.vehicle.pos
    this.events.push({ kind, time: td.time, x: p[0], y: p[1], z: p[2], value, what, speedKmh: td.vehicle.forwardSpeed * 3.6 })
  }
}

const WHEELS = ['front left wheel', 'front right wheel', 'rear left wheel', 'rear right wheel']
const scratch = new Float64Array(3)
