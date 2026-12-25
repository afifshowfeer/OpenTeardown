/**
 * Phase 6's bench (TRUCK.md section 4, the chassis rows): the chassis on free-rolling wheels (lib/freeWheels.ts). Each scenario
 * returns its figures and a Recorder; run.ts's `chassis` case plots them, tests/chassis.test.ts checks the figures.
 *
 * The truck faces north (heading π/2) at the origin unless said: its left (+X) is west, its front (+Z) north.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flatGround, type Ground } from '@openteardown/drive/world/ground.ts'
import { AXLE_Z, G, GEOMETRY, SUSPENSION, TYRE } from '../../src/spec.ts'
import { AXLE, sideOf } from '../../src/sim/axle.ts'
import { Body, Chassis } from '../../src/sim/chassis.ts'
import { AXLES, BODY_STEP, WHEELS } from '../../src/sim/contracts.ts'
import { leafFriction } from '../../src/sim/leafSpring.ts'
import { FreeWheels } from './lib/freeWheels.ts'
import { crest, platformGround, tiltTable, type Platform } from './lib/chassisGround.ts'
import { Recorder } from './lib/record.ts'

export const NORTH = Math.PI / 2
const PARK = 3000

/** Where wheel i's patch is at rest, world (the truck at the origin facing north). */
export function wheelSpot(i: number): [number, number] {
  return [-sideOf(i) * AXLE.wheelX, AXLE_Z[i >> 1]]
}

/** A parked truck (every wheel braked) at rest on `ground`, settled for `seconds`. */
export function parked(ground: Ground, ballast = 0, seconds = 1.5) {
  const c = new Chassis({ ballast })
  const rig = new FreeWheels(c)
  c.reset(ground, 0, 0, NORTH)
  rig.brake.fill(PARK)
  rig.run(ground, seconds)
  return { c, rig }
}

function mean(values: number[]) {
  let s = 0
  for (const v of values) s += v
  return values.length ? s / values.length : 0
}

// ---------------------------------------------------------------------------------------------------------------------
// Static loads
// ---------------------------------------------------------------------------------------------------------------------

/** Each wheel's load (kg) averaged over the last half second of 3 s parked on the flat; each axle's; their sum over the weight. */
export function staticLoads(ballast = 0) {
  const g = flatGround(0)
  const { c, rig } = parked(g, ballast, 2.5)
  const sums = new Float64Array(WHEELS)
  let n = 0
  rig.run(g, 0.5, () => {
    for (let i = 0; i < WHEELS; i++) sums[i] += c.load[i]
    n++
  })
  const wheels = [...sums].map((s) => s / n / G)
  const axles = [0, 1, 2, 3].map((a) => wheels[2 * a] + wheels[2 * a + 1])
  const total = wheels.reduce((a, b) => a + b, 0)
  return { wheels, axles, total, mass: c.mass, ratio: total / c.mass, rescues: c.rescues }
}

// ---------------------------------------------------------------------------------------------------------------------
// Articulation
// ---------------------------------------------------------------------------------------------------------------------

export const LOAD_COLUMNS = ['t', 'lift', ...Array.from({ length: WHEELS }, (_, i) => `share${i}`), 'roll1', 'roll2', 'roll3', 'roll4', 'frameRoll', 'beamL', 'beamR']

function loadRow(c: Chassis, t: number, lift: number) {
  const row = [t, lift]
  for (let i = 0; i < WHEELS; i++) row.push(c.load[i] / c.staticLoad[i])
  for (let a = 0; a < AXLES; a++) row.push((c.roll[a] * 180) / Math.PI)
  row.push(frameRoll(c))
  row.push(c.seats.beam[0], c.seats.beam[1])
  return row
}

/** The frame's roll against the world, degrees, positive left side up. */
export function frameRoll(c: Chassis) {
  // The frame's X (left) axis's rise.
  return (Math.asin(Math.max(-1, Math.min(1, c.R[6]))) * 180) / Math.PI
}

/**
 * Wheel i on a block: a jack under it rising 0.1 m/s to `height`, held 2 s, every wheel braked. The least share of its static
 * load any other wheel keeps over the last second.
 */
export function wheelOnBlock(i: number, height = 0.5) {
  const [x, y] = wheelSpot(i)
  const block: Platform = { x0: x - 0.35, x1: x + 0.35, y0: y - 0.45, y1: y + 0.45, height: 0, bevel: 0.15 }
  const g = platformGround([block])
  const { c, rig } = parked(g, 0, 1)
  const rec = new Recorder(LOAD_COLUMNS)
  const rise = height / 0.1
  let least = Infinity
  let worst = -1
  let n = 0
  rig.run(g, rise + 2, (t) => {
    block.height = Math.min(height, (t - 1) * 0.1)
    if (n++ % 20 === 0) rec.push(...loadRow(c, t, block.height))
    if (t > rise + 2) {
      for (let j = 0; j < WHEELS; j++) {
        if (j === i) continue
        const s = c.load[j] / c.staticLoad[j]
        if (s < least) { least = s; worst = j }
      }
    }
  })
  return { least, worst, rec, c, ground: g, rescues: c.rescues, deepest: c.deepest }
}

/** The highest block (to 1 cm, up to `most`) wheel i can be put on with every other wheel keeping `share` of its static load. */
export function blockLimit(i: number, share = 0.3, most = 0.5) {
  let lo = 0, hi = most
  if (wheelOnBlock(i, most).least >= share) return most
  while (hi - lo > 0.01) {
    const mid = (lo + hi) / 2
    if (wheelOnBlock(i, mid).least >= share) lo = mid
    else hi = mid
  }
  return lo
}

/** Both of axle 3's wheels on a step rising to `height`: axle 3's and axle 4's loads over the last second, kg. */
export function bogieStep(height = 0.3) {
  const y = AXLE_Z[2]
  const step: Platform = { x0: -1.8, x1: 1.8, y0: y - 0.45, y1: y + 0.45, height: 0, bevel: 0.2 }
  const g = platformGround([step])
  const { c, rig } = parked(g, 0, 1)
  const rec = new Recorder(LOAD_COLUMNS)
  const rise = height / 0.1
  const l3: number[] = [], l4: number[] = []
  let n = 0
  rig.run(g, rise + 2, (t) => {
    step.height = Math.min(height, (t - 1) * 0.1)
    if (n++ % 20 === 0) rec.push(...loadRow(c, t, step.height))
    if (t > rise + 2) {
      l3.push((c.load[4] + c.load[5]) / G)
      l4.push((c.load[6] + c.load[7]) / G)
    }
  })
  const a3 = mean(l3), a4 = mean(l4)
  return { axle3: a3, axle4: a4, difference: Math.abs(a3 - a4) / ((a3 + a4) / 2), beam: [...c.seats.beam], rec, c, ground: g }
}

// ---------------------------------------------------------------------------------------------------------------------
// Tilt table
// ---------------------------------------------------------------------------------------------------------------------

/** The table tilting 1°/s (the truck's left side going up), every wheel braked: the angle at which its left wheels have all
 *  lifted (each under 1 % of its static load). */
export function tilt(ballast = 0) {
  const { table, ground } = tiltTable()
  const { c, rig } = parked(ground, ballast, 1)
  const rec = new Recorder([...LOAD_COLUMNS, 'angle'])
  let lifted = NaN
  let n = 0
  const rate = Math.PI / 180
  // The downhill tyres' place along the deck (x over cos θ on the plane z = −x tan θ): how far they slid down it.
  const along = () => (c.contactPoint[3] + c.contactPoint[15]) / 2 / Math.cos(table.angle)
  const from = along()
  const steps = Math.round(50 / BODY_STEP)
  for (let s = 0; s < steps && !(lifted > 0); s++) {
    table.angle += rate * BODY_STEP
    rig.step(ground)
    let up = true
    for (let i = 0; i < WHEELS; i += 2) if (c.load[i] > 0.01 * c.staticLoad[i]) up = false
    if (up) lifted = (table.angle * 180) / Math.PI
    if (n++ % 50 === 0) rec.push(...loadRow(c, rig.time, 0), (table.angle * 180) / Math.PI)
  }
  return { angle: lifted, rec, slid: along() - from, c, rescues: c.rescues }
}

// ---------------------------------------------------------------------------------------------------------------------
// Turning circle
// ---------------------------------------------------------------------------------------------------------------------

/** Pushes the truck at the coupling along its own axis to hold `speed` m/s (a steady force, eased off above it). */
function pusher(rig: FreeWheels, speed: number, most: number) {
  const e = rig.push(GEOMETRY.coupling, [0, 0, 0])
  return () => {
    const v = rig.chassis.forwardSpeed
    e.force[2] = Math.max(0, Math.min(1, (speed - v) / 0.3)) * most
  }
}

/**
 * Full left lock at walking pace (2 m/s), pushed at the coupling. The circle its body sweeps, wall to wall (twice the furthest
 * any frame point gets from the turning centre), and kerb to kerb (twice the furthest tyre patch); and how far the bogie's
 * tyres slip sideways (their slip angles, degrees: the scrub).
 */
export function turningCircle(direction = 1) {
  const g = flatGround(0)
  const c = new Chassis()
  const rig = new FreeWheels(c)
  c.reset(g, 0, 0, NORTH)
  rig.steer = direction
  const push = pusher(rig, 2, 0.06 * c.mass * G)
  const path: number[][] = []
  const rec = new Recorder(['t', 'x', 'y', 'speed', 'alpha1', 'alpha2', 'alpha3', 'alpha4', 'scrub3', 'scrub4'])
  let n = 0
  rig.run(g, 40, (t) => {
    push()
    if (n++ % 50 === 0) {
      const al = (i: number) => (Math.atan2(c.vy[i], Math.max(0.1, Math.abs(c.vx[i]))) * 180) / Math.PI
      rec.push(t, c.pos[0], c.pos[1], c.forwardSpeed, al(0), al(2), al(4), al(6), c.fy[4] + c.fy[5], c.fy[6] + c.fy[7])
      if (t > 15) path.push([c.pos[0], c.pos[1]])
    }
  })
  // The centre of the path's circle (least squares, Kåsa's fit).
  let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0
  for (const [x, y] of path) {
    const z = x * x + y * y
    sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; sz += z
  }
  const m = path.length
  // [sxx sxy sx; sxy syy sy; sx sy m] [A B C] = [sxz syz sz]: centre (A/2, B/2).
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, m]]
  const r = [sxz, syz, sz]
  const sol = solve3(M, r)
  const cx = sol[0] / 2, cy = sol[1] / 2
  let wall = 0
  const p = [0, 0, 0]
  for (let k = 0; k < c.pointBody.length; k++) {
    if (c.pointBody[k] !== Body.Frame && c.pointBody[k] !== Body.FrameRear) continue
    c.pointPlace(k, p)
    wall = Math.max(wall, Math.hypot(p[0] - cx, p[1] - cy))
  }
  let kerb = 0
  for (let i = 0; i < WHEELS; i++) kerb = Math.max(kerb, Math.hypot(c.contactPoint[3 * i] - cx, c.contactPoint[3 * i + 1] - cy))
  const tail = (name: string) => mean(rec.column(name).slice(-100))
  return {
    wall: 2 * wall, kerb: 2 * kerb + TYRE.width, centre: [cx, cy], rec, c,
    scrub: [tail('alpha3'), tail('alpha4')], steered: [tail('alpha1'), tail('alpha2')], rescues: c.rescues,
  }
}

function solve3(A: number[][], b: number[]) {
  const m = A.map((row, i) => [...row, b[i]])
  for (let i = 0; i < 3; i++) {
    let p = i
    for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k
    ;[m[i], m[p]] = [m[p], m[i]]
    for (let k = i + 1; k < 3; k++) {
      const f = m[k][i] / m[i][i]
      for (let j = i; j < 4; j++) m[k][j] -= f * m[i][j]
    }
  }
  const x = [0, 0, 0]
  for (let i = 2; i >= 0; i--) {
    let s = m[i][3]
    for (let j = i + 1; j < 3; j++) s -= m[i][j] * x[j]
    x[i] = s / m[i][i]
  }
  return x
}

// ---------------------------------------------------------------------------------------------------------------------
// Drops
// ---------------------------------------------------------------------------------------------------------------------

export type Attitude = 'flat' | 'nose' | 'side'

/**
 * Dropped from rest with its lowest tyre `height` m above flat ground: level, nose down (8.6°) or on one side (8.6°, the left
 * up). The bounce: how high it is thrown back off the ground once it has landed (its first tyre has touched): the most its
 * lowest tyre rises above the ground while no tyre is on it, over the drop (the tail still coming down after a nose-first
 * landing does not count: only after its centre of mass has once been rising); the body's overshoot (the most its centre of mass rises above where it ends at rest,
 * after it was lowest, over the drop); when it settles (s after it has landed, every tyre down: within 1 cm of rest and under
 * 5 cm/s from then on; and `settleFromTouch`, from its first tyre's touch);
 * how deep any point went; the rescues.
 */
export function drop(height: number, attitude: Attitude) {
  const g = flatGround(0)
  const c = new Chassis()
  const rig = new FreeWheels(c)
  c.reset(g, 0, 0, NORTH)
  c.pose(NORTH, attitude === 'nose' ? -0.15 : 0, attitude === 'side' ? 0.15 : 0)
  c.contact(g)
  const p = [0, 0, 0]
  const lowestTyre = () => {
    let low = Infinity
    for (let i = 0; i < WHEELS; i++) {
      c.wheelPlace(i, p)
      low = Math.min(low, p[2] - TYRE.radius)
    }
    return low
  }
  c.pos[2] += height - lowestTyre()
  const rec = new Recorder(['t', 'z', 'vz', 'lowestTyre', 'deepest', 'heave1', 'heave3', 'load1', 'load3'])
  const z: number[] = [], vz: number[] = [], ts: number[] = []
  let touched = NaN
  let deepest = 0
  let hop = 0
  let n = 0
  let rising = false
  let landed = NaN
  const down = new Uint8Array(WHEELS)
  rig.run(g, 5, (t) => {
    for (let i = 0; i < WHEELS; i++) if (c.load[i] > 0) down[i] = 1
    if (!(landed >= 0) && down.every((d) => d)) landed = t
    const on = c.load.some((l) => l > 0)
    if (!(touched >= 0) && on) touched = t
    if (touched >= 0 && c.vel[2] > 0) rising = true
    const low = lowestTyre()
    if (rising && !on) hop = Math.max(hop, low)
    deepest = Math.max(deepest, c.deepest)
    z.push(c.pos[2]); vz.push(c.vel[2]); ts.push(t)
    if (n++ % 10 === 0) rec.push(t, c.pos[2], c.vel[2], low, c.deepest, c.heave[0], c.heave[2], c.load[0] / c.staticLoad[0], c.load[4] / c.staticLoad[4])
  })
  const rest = z[z.length - 1]
  let lowest = 0
  for (let k = 0; k < z.length; k++) if (z[k] < z[lowest]) lowest = k
  let over = 0
  for (let k = lowest; k < z.length; k++) over = Math.max(over, z[k] - rest)
  let settled = ts[ts.length - 1]
  for (let k = z.length - 1; k >= 0; k--) {
    if (Math.abs(z[k] - rest) > 0.01 || Math.abs(vz[k]) > 0.05) break
    settled = ts[k]
  }
  return {
    height, attitude, bounce: hop / height, overshoot: over / height, settle: settled - landed, settleFromTouch: settled - touched, deepest,
    rescues: c.rescues, rec,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Thrown down on any side

/**
 * The truck thrown at flat ground at 2 to 6 m/s, tumbling, on any side (`seed`: 0 up; its ballast is seed % 3): the most its energy
 * grew from one moment with nothing touching the ground to a later one, J, and as metres the whole truck could be lifted with it.
 * In the air nothing is held in tyres or the ground's give, so any growth comes from nowhere (task 13 phase 12).
 */
export function throwDown(seed: number) {
  let a = Math.imul(seed + 1, 0x9e3779b9) >>> 0
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const g = flatGround(0)
  const c = new Chassis({ ballast: seed % 3 })
  const rig = new FreeWheels(c)
  c.reset(g, 0, 0, NORTH)
  c.pose(NORTH, (rnd() - 0.5) * 1.2, (rnd() - 0.5) * 2 * Math.PI)
  c.contact(g)
  const p = [0, 0, 0]
  let low = Infinity
  for (let k = 0; k < c.nPoints; k++) { c.pointPlace(k, p); low = Math.min(low, p[2]) }
  for (let i = 0; i < WHEELS; i++) { c.wheelPlace(i, p); low = Math.min(low, p[2] - TYRE.radius) }
  c.pos[2] += 0.3 - low
  c.vel[0] = (rnd() - 0.5) * 10; c.vel[1] = (rnd() - 0.5) * 10; c.vel[2] = -2 - 4 * rnd()
  for (let k = 0; k < 3; k++) c.omega[k] = (rnd() - 0.5) * 3
  let least = Infinity, gain = 0, n = 0
  rig.run(g, 1.6, () => {
    if (n++ % 10 || c.load.some((l) => l > 0) || c.pointLoad.some((l) => l > 0)) return
    const e = c.energy()
    gain = Math.max(gain, e - least)
    least = Math.min(least, e)
  })
  return { gain, lift: gain / (c.mass * G), rescues: c.rescues }
}

/**
 * The truck set spinning about (pitch, yaw, roll), rad/s, high in the air, for half a second: what its energy grew and fell by at
 * most, J. Nothing touches it, so it may only fall (the dampers).
 */
export function spinInAir(spin: readonly [number, number, number], ballast = 0) {
  const g = flatGround(0)
  const c = new Chassis({ ballast })
  const rig = new FreeWheels(c)
  c.reset(g, 0, 0, NORTH)
  c.contact(g)
  c.pos[2] += 200
  c.vel[0] = 8; c.vel[1] = 5
  // The springs come to rest first.
  rig.run(g, 1)
  c.omega.set(spin)
  const e0 = c.energy()
  let grew = 0, fell = 0
  rig.run(g, 0.5, () => {
    const d = c.energy() - e0
    grew = Math.max(grew, d); fell = Math.max(fell, -d)
  })
  return { grew, fell, limit: c.mass * G * 0.5 }
}

// ---------------------------------------------------------------------------------------------------------------------
// Leaf friction against a damper
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A spring seat stroked X sin(ωt) at `hz`: the energy leaf friction takes per cycle, as the damping that would take the same
 * (c = W / (π ω X²), N·s/m), at each amplitude in `amplitudes` (m). With the seat's static load `load` (N).
 */
export function leafDamping(load: number, hz: number, amplitudes: readonly number[]) {
  const w = 2 * Math.PI * hz
  const give = new Float64Array(1)
  return amplitudes.map((X) => {
    give[0] = 0
    const n = 4000
    const h = 1 / hz / n
    let work = 0
    // Two cycles; the second counted (the first takes up the give).
    for (let k = 0; k < 2 * n; k++) {
      const t = k * h
      const v = X * w * Math.cos(w * t)
      const f = leafFriction(give, 0, v, h, load)
      if (k >= n) work += f * v * h
    }
    return work / (Math.PI * w * X * X)
  })
}

/** The front damper's equivalent: its bump and rebound rates, each half a cycle. */
export const DAMPER_EQUIVALENT = (SUSPENSION.frontDamper.bump + SUSPENSION.frontDamper.rebound) / 2

// ---------------------------------------------------------------------------------------------------------------------
// A pull at the coupling (3.12)
// ---------------------------------------------------------------------------------------------------------------------

/** A steady pull of `force` N backwards at the coupling, the brakes off, on the flat: the acceleration it gives (m/s², backwards)
 *  against force over mass, and each axle's load change (kg). */
export function pull(force = 10000) {
  const g = flatGround(0)
  const c = new Chassis()
  const rig = new FreeWheels(c)
  c.reset(g, 0, 0, NORTH)
  rig.run(g, 1)
  const before = [0, 1, 2, 3].map((a) => (c.load[2 * a] + c.load[2 * a + 1]) / G)
  rig.push(GEOMETRY.coupling, [0, 0, -force])
  const v0 = c.forwardSpeed
  rig.run(g, 2)
  const v1 = c.forwardSpeed
  const after = [0, 1, 2, 3].map((a) => (c.load[2 * a] + c.load[2 * a + 1]) / G)
  // What it should be: the pull less rolling resistance, over the mass and the eight wheels' inertia at the rim.
  let rolling = 0
  for (let i = 0; i < WHEELS; i++) rolling += c.rollingCapacity(i) / TYRE.rollingRadius
  const wheels = (WHEELS * TYRE.wheelInertia) / (TYRE.rollingRadius * TYRE.rollingRadius)
  return { accel: -(v1 - v0) / 2, expected: (force - rolling) / (c.mass + wheels), change: after.map((v, a) => v - before[a]), rescues: c.rescues }
}

// ---------------------------------------------------------------------------------------------------------------------
// Ramp-over
// ---------------------------------------------------------------------------------------------------------------------

/** Pushed at 1.5 m/s over a ridge `height` m high with 1 in 3 sides and a short top: the frame's least clearance over it, and
 *  whether anything but the tyres touched. */
export function rampOver(height = 0.5) {
  const g = crest(12, height, 1 / 3, 0.4)
  const c = new Chassis()
  const rig = new FreeWheels(c)
  c.reset(g, 0, 0, NORTH)
  const push = pusher(rig, 1.5, 0.3 * c.mass * G)
  let body = 0
  let deepest = 0
  const rec = new Recorder(['t', 'y', 'speed', 'bodyForce', 'axleForce', 'heave1', 'heave2', 'heave3', 'heave4'])
  let n = 0
  rig.run(g, 22, (t) => {
    push()
    body = Math.max(body, c.bodyForce[0])
    deepest = Math.max(deepest, c.deepest)
    if (n++ % 50 === 0) rec.push(t, c.pos[1], c.forwardSpeed, c.bodyForce[0], c.bodyForce[1] + c.bodyForce[2], c.heave[0], c.heave[1], c.heave[2], c.heave[3])
  })
  return { body, deepest, passed: c.pos[1] > 12 + 5, rec, rescues: c.rescues }
}

// ---------------------------------------------------------------------------------------------------------------------
// The rock crawl's easy line, on the real island
// ---------------------------------------------------------------------------------------------------------------------

/** The rock crawl's two lines (features.json, zone 4's rock field): world x, y points. */
export function crawlLines(terrainDir: string): { easy: number[][]; hard: number[][] } {
  const features = JSON.parse(readFileSync(join(terrainDir, 'features.json'), 'utf8')) as { features: { kind: string; lines?: { easy: number[][]; hard: number[][] } }[] }
  const field = features.features.find((f) => f.kind === 'rock_field' && f.lines)
  if (!field?.lines) throw new Error('no rock field with lines in features.json')
  return field.lines
}

/** How far ahead of the bogie's middle the crawl's steering aims, m (beyond the wheelbase to axle 1). */
const LOOK_AHEAD = 4.5

/** Room the crawl's line keeps from a solid's edge beyond the truck's half width, m: the steering's own wander (PROVISIONAL). */
const CRAWL_ROOM = 0.4

/** The tightest bend the crawl's line keeps, m (PROVISIONAL: the truck's 10 m at its middle and some room for the steering). */
const CRAWL_RADIUS = 12

/** The bumper's reach ahead of the bogie's middle, m: what swings wide on a bend. */
const SWING = AXLE_Z[0] + GEOMETRY.frontOverhang - GEOMETRY.bogieZ

/** The frame's end behind the bogie's middle, m. */
const REAR = GEOMETRY.bogieZ - (AXLE_Z[3] - GEOMETRY.rearOverhang)

/** A line's point at distance b along it, and its direction there: [x, y, tx, ty]. */
function pointAt(line: number[][], along: number[], b: number) {
  let k = 1
  while (k < line.length - 1 && along[k] < b) k++
  const ex = line[k][0] - line[k - 1][0], ey = line[k][1] - line[k - 1][1], L = Math.hypot(ex, ey)
  const f = (b - along[k - 1]) / Math.max(1e-9, L)
  return [line[k - 1][0] + f * ex, line[k - 1][1] + f * ey, ex / L, ey / L]
}

/** A line's tightest bend, m: each point's turn over the 2 m either side of it. */
function tightest(line: number[][]) {
  let least = Infinity
  for (let k = 4; k < line.length - 4; k++) {
    const p = line[k - 4], q = line[k], r = line[k + 4]
    const a = Math.atan2(q[1] - p[1], q[0] - p[0]), b = Math.atan2(r[1] - q[1], r[0] - q[0])
    const turn = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
    const L = (Math.hypot(q[0] - p[0], q[1] - p[1]) + Math.hypot(r[0] - q[0], r[1] - q[1])) / 2
    if (turn > 1e-9) least = Math.min(least, L / turn)
  }
  return least
}

/**
 * The car's line made to fit the truck: its bends eased to `CRAWL_RADIUS`, then moved sideways, away from each solid near it (the stumps beside the easy line), until
 * the truck's half width and `CRAWL_ROOM` clear the solid's edge, the move eased in and out over 10 m either side. PROVISIONAL:
 * the car's lines are drawn for a car 1.8 m wide; the truck is 2.5 m. Returns the moved points and each solid's move, m.
 */
export function truckLine(ground: Ground, car: number[][]) {
  // First the bends the truck can take: smoothed (each point to its neighbours' middle, the ends kept) until no bend is tighter
  // than `CRAWL_RADIUS` (the car's line has bends of 4 m; the truck's tightest is 10 m at its middle).
  const line = car.map((p) => [p[0], p[1]])
  for (let pass = 0; pass < 2000 && tightest(line) < CRAWL_RADIUS; pass++) {
    const was = line.map((p) => [p[0], p[1]])
    for (let k = 1; k < line.length - 1; k++) {
      line[k][0] = 0.5 * was[k][0] + 0.25 * (was[k - 1][0] + was[k + 1][0])
      line[k][1] = 0.5 * was[k][1] + 0.25 * (was[k - 1][1] + was[k + 1][1])
    }
  }
  const along = [0]
  for (let k = 1; k < line.length; k++) along.push(along[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]))
  const half = GEOMETRY.width / 2
  const moves: { at: number; off: number; move: number }[] = []
  const seen = new Set<unknown>()
  for (const p of line) {
    for (const sol of ground.solidsNear(p[0], p[1], half + CRAWL_ROOM + 1)) {
      if (seen.has(sol) || sol.shape === 'wall') continue
      seen.add(sol)
      const sx = sol.shape === 'cylinder' || sol.shape === 'hull' ? sol.x : sol.centre[0], sy = sol.shape === 'cylinder' || sol.shape === 'hull' ? sol.y : sol.centre[1]
      const rad = sol.shape === 'cylinder' ? sol.radius : sol.shape === 'hull' ? sol.r : sol.shape === 'box' ? 0.5 * Math.hypot(sol.size[0], sol.size[1]) : Math.max(sol.radii[0], sol.radii[1])
      // The nearest point of the line, and the solid's side of it (left +).
      let best = Infinity, off = 0, at = 0
      for (let j = 0; j < line.length - 1; j++) {
        const ax = line[j][0], ay = line[j][1], ex = line[j + 1][0] - ax, ey = line[j + 1][1] - ay, L = Math.hypot(ex, ey)
        const t = Math.max(0, Math.min(1, ((sx - ax) * ex + (sy - ay) * ey) / (L * L)))
        const d = Math.hypot(ax + t * ex - sx, ay + t * ey - sy)
        if (d < best) { best = d; off = Math.sign(ex * (sy - ay) - ey * (sx - ax)) * d; at = along[j] + t * L }
      }
      // The truck's outline swept along the line (its bogie's middle on it, heading along it): on a bend the front swings wide.
      // The most the solid comes inside the outline, side on, is how far the line must move away from it.
      let need = 0
      for (let b = at - SWING - 1; b <= at + REAR + 1; b += 0.25) {
        const [px, py, tx, ty] = pointAt(line, along, b)
        const u = (sx - px) * tx + (sy - py) * ty, v = (sy - py) * tx - (sx - px) * ty
        if (u < -REAR - rad || u > SWING + rad) continue
        if (Math.sign(v) !== Math.sign(off)) continue
        need = Math.max(need, half + CRAWL_ROOM + rad - Math.abs(v))
      }
      if (need > 0) moves.push({ at, off, move: -Math.sign(off) * need })
    }
  }
  const out = line.map((p, k) => {
    let m = 0
    for (const mv of moves) {
      const d = Math.abs(along[k] - mv.at)
      const w = d < 3 ? 1 : d < 13 ? 0.5 + 0.5 * Math.cos((Math.PI * (d - 3)) / 10) : 0
      if (Math.abs(mv.move * w) > Math.abs(m)) m = mv.move * w
    }
    const a = line[Math.max(0, k - 1)], b = line[Math.min(line.length - 1, k + 1)]
    const tx = b[0] - a[0], ty = b[1] - a[1], L = Math.hypot(tx, ty)
    return [p[0] - (ty / L) * m, p[1] + (tx / L) * m]
  })
  return { line: out, moves }
}

export function crawl(ground: Ground, line: number[][], metres = Infinity, seconds = 240, pictures = 4) {
  const c = new Chassis()
  const rig = new FreeWheels(c)
  // Distance along the line at each point.
  const along = [0]
  for (let k = 1; k < line.length; k++) along.push(along[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]))
  const end = Math.min(metres, along[along.length - 1] - 4)
  const at = (s: number) => {
    let k = 1
    while (k < line.length - 1 && along[k] < s) k++
    const f = (s - along[k - 1]) / Math.max(1e-9, along[k] - along[k - 1])
    return [line[k - 1][0] + f * (line[k][0] - line[k - 1][0]), line[k - 1][1] + f * (line[k][1] - line[k - 1][1])]
  }
  const start = at(2), next = at(6)
  c.reset(ground, start[0], start[1], Math.atan2(next[1] - start[1], next[0] - start[0]))
  rig.stopWheels()
  const e = rig.push(GEOMETRY.coupling, [0, 0, 0])
  const most = 0.25 * c.mass * G
  const rec = new Recorder([
    't', 's', 'speed', 'push', 'off', 'roll1', 'roll2', 'roll3', 'roll4', 'frameRoll', 'twist', 'beamL', 'beamR', 'heave1', 'heave3',
    'leastShare', 'lifted', 'bodyForce', 'axleForce', 'deepest',
  ])
  const candidates: { twist: number; s: number; state: Float64Array; t: number }[] = []
  // The truck's place along the line: the nearest point, searched forward from the last.
  let k0 = 0
  const progress = (x: number, y: number) => {
    let best = Infinity, bs = 0
    for (let k = Math.max(0, k0 - 5); k < Math.min(line.length - 1, k0 + 40); k++) {
      const ax = line[k][0], ay = line[k][1], bx = line[k + 1][0], by = line[k + 1][1]
      const ex = bx - ax, ey = by - ay
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)))
      const d = Math.hypot(ax + t * ex - x, ay + t * ey - y)
      if (d < best) { best = d; bs = along[k] + t * Math.hypot(ex, ey); k0 = k }
    }
    return { s: bs, off: best }
  }
  let s = 0
  let deepest = 0
  let lifted = 0
  let leastShare = Infinity
  let n = 0
  const p = [0, 0, 0]
  const steps = Math.round(seconds / BODY_STEP)
  for (let step = 0; step < steps && s < end; step++) {
    // The steering aims from the bogie's middle (the turning centre's line) at a point ahead.
    c.toWorld(0, 0, GEOMETRY.bogieZ, p)
    const pr = progress(p[0], p[1])
    s = pr.s
    const aim = at(s + LOOK_AHEAD + Math.abs(GEOMETRY.bogieZ))
    const dx = aim[0] - p[0], dy = aim[1] - p[1]
    const h = c.heading
    // The aim point's angle off the heading, and the radius that reaches it.
    const ang = Math.atan2(dy, dx) - h
    const a = Math.atan2(Math.sin(ang), Math.cos(ang))
    const ld = Math.hypot(dx, dy)
    const curvature = (2 * Math.sin(a)) / ld
    // Steering for that radius (steering.ts's law, inverted): the inner wheel of axle 1 at atan(base / (R − kingpin)).
    const R = 1 / Math.max(1e-6, Math.abs(curvature))
    const inner = Math.atan((AXLE_Z[0] - GEOMETRY.bogieZ) / Math.max(1e-3, R - 1.0))
    rig.steer = Math.sign(curvature) * Math.min(1, inner / ((45 * Math.PI) / 180))
    const v = c.forwardSpeed
    e.force[2] = most * Math.max(0, Math.min(1, (1.2 - v) / 0.4))
    rig.brake.fill(v > 1.8 ? 4000 : 0)
    rig.step(ground)
    deepest = Math.max(deepest, c.deepest)
    let least = Infinity, off = 0
    for (let i = 0; i < WHEELS; i++) {
      const sh = c.load[i] / c.staticLoad[i]
      least = Math.min(least, sh)
      if (c.load[i] <= 0) off++
    }
    if (step > 2000) { leastShare = Math.min(leastShare, least); lifted = Math.max(lifted, off) }
    if (n++ % 20 === 0) {
      rec.push(rig.time, s, v, e.force[2], pr.off, ...[0, 1, 2, 3].map((a) => (c.roll[a] * 180) / Math.PI), frameRoll(c), (c.twist[0] * 180) / Math.PI,
        c.seats.beam[0], c.seats.beam[1], c.heave[0], c.heave[2], least, off, c.bodyForce[0], c.bodyForce[1] + c.bodyForce[2], c.deepest)
      // Axle twist: the most any two axles' roll differs (against the frame), degrees.
      let lo = Infinity, hi = -Infinity
      for (let a = 0; a < AXLES; a++) { lo = Math.min(lo, c.roll[a]); hi = Math.max(hi, c.roll[a]) }
      const twist = ((hi - lo) * 180) / Math.PI
      // The most twisted moment of each 4 m, its state kept for a picture.
      const bucket = Math.floor(s / 4)
      if (step > 2000 && pictures > 0 && (!candidates[bucket] || candidates[bucket].twist < twist)) {
        candidates[bucket] = { twist, s, t: rig.time, state: c.snapshot() }
      }
    }
  }
  // The pictures: the most twisted moments, each at least 8 m from the others.
  const ranked = candidates.filter((x) => x).sort((x, y) => y.twist - x.twist)
  const chosen: typeof candidates = []
  for (const cand of ranked) {
    if (chosen.length >= pictures) break
    if (chosen.every((ch) => Math.abs(ch.s - cand.s) > 8)) chosen.push(cand)
  }
  chosen.sort((x, y) => x.s - y.s)
  return {
    rec, chassis: c, reached: s, end, time: rig.time, deepest, lifted, leastShare, rescues: c.rescues,
    pictures: chosen.map(({ s, t, twist, state }) => ({ s, t, twist, state })),
  }
}
