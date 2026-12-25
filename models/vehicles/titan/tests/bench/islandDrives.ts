/**
 * Phase 7's scripted drives on the real island (TRUCK.md phase 7 step 2): the whole truck (src/sim/truck.ts) driven by the
 * pilot (lib/pilot.ts) along a road or a line, with the figures each needs: the long straight end to end flat out, the hill
 * climb to the summit, the rock crawl's easy line (as phase 6 fitted it to the truck), and the forest trail's mud and
 * puddles (the island has no ford: the wettest ground there is, *provisional*). Also the list of places where the truck
 * does not fit (phase 7 step 5), from the roads' bends and widths and the challenges' gates.
 */

import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Ground } from '../../../aster-a1/src/world/ground.ts'
import type { Terrain } from '../../../aster-a1/src/world/terrain.ts'
import { loadTerrainFromDir } from '../../../aster-a1/src/world/terrainNode.ts'
import { AXLE_Z, GEOMETRY, TYRE } from '../../src/spec.ts'
import { Assist } from '../../src/sim/assists.ts'
import { BODY_STEP, WHEELS } from '../../src/sim/contracts.ts'
import { Truck } from '../../src/sim/truck.ts'
import { crawlLines, truckLine } from './chassisBench.ts'
import { curvatureAt, lineAt, makeLine, Pilot, type Line } from './lib/pilot.ts'
import { Recorder } from './lib/record.ts'

export const TERRAIN_DIR = fileURLToPath(new URL('../../../aster-a1/world/export', import.meta.url))

let cached: Terrain | null = null
/** The island, loaded once. */
export function island(): Terrain {
  return (cached ??= loadTerrainFromDir(TERRAIN_DIR))
}

/** A road's centre line (or a stretch of it, by distance along it), as a Line; reversed if asked. */
export function roadLine(T: Terrain, name: string, from = 0, to = Infinity, reverse = false): Line {
  const r = T.roads.find((x) => x.name === name)
  if (!r) throw new Error(`no road ${name}`)
  const pts: number[][] = []
  for (let k = 0; k < r.n; k++) if (r.s[k] >= from && r.s[k] <= to) pts.push([r.x[k], r.y[k]])
  if (reverse) pts.reverse()
  return makeLine(pts)
}

export interface DriveOptions {
  level?: number
  kmh: number
  ballast?: number
  frontDrive?: number
  locks?: number
  startGear?: number
  topGear?: number
  lateral?: number
  /** Give up after this, s. */
  seconds?: number
  /** Start this far along the line, m. */
  from?: number
  /** After the pilot each step: a hand of its own on the gears (the Real driver, lib/realHand.ts). */
  hand?: { step(): void }
  /** Made with the truck and pilot (to build `hand` on them). */
  makeHand?: (t: Truck, pilot: Pilot) => { step(): void }
}

export interface DriveResult {
  name: string
  done: boolean
  seconds: number
  metres: number
  kmhMean: number
  kmhMost: number
  /** The most the bogie's middle was off the line, m. */
  offMost: number
  /** The most tilt from upright, degrees; the deepest body, axle or beam point, m; rescues by the contact rule. */
  tiltMost: number
  deepest: number
  rescues: number
  stalls: number
  sea: number
  rightings: number
  /** Least share of its static load any wheel kept, and the most wheels off the ground at once. */
  leastShare: number
  liftedMost: number
  /** The most any corner of the body (bumper and frame end, either side) was from the line, m: against a road's half width. */
  cornerMost: number
  /** The same for the tyres' outer walls, m. */
  wheelMost: number
  /** Where the least wheel share happened: wheel, distance along, km/h. */
  leastAt: [number, number, number]
  gears: number[]
  rec: Recorder
}

/** The body's four corners in the truck's frame (x left, z forward), m. */
const CORNERS = [
  [GEOMETRY.width / 2, GEOMETRY.frontZ], [-GEOMETRY.width / 2, GEOMETRY.frontZ],
  [GEOMETRY.width / 2, GEOMETRY.rearZ], [-GEOMETRY.width / 2, GEOMETRY.rearZ],
] as const

/** The tyres' outer walls at each axle, either side. */
const WHEEL_WALLS = AXLE_Z.flatMap((z) => [[GEOMETRY.track / 2 + TYRE.width / 2, z], [-GEOMETRY.track / 2 - TYRE.width / 2, z]])

/** How far a point is from the line, searched within 15 m of distance s along it, m. */
export function offsetFrom(L: Line, s: number, px: number, py: number) {
  let lo = 0, hi = L.x.length - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (L.s[m] <= s - 15) lo = m
    else hi = m
  }
  let best = Infinity
  for (let k = lo; k < L.x.length - 1 && L.s[k] < s + 15; k++) {
    const ax = L.x[k], ay = L.y[k], ex = L.x[k + 1] - ax, ey = L.y[k + 1] - ay
    const e2 = ex * ex + ey * ey || 1e-9
    const u = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / e2))
    best = Math.min(best, Math.hypot(ax + u * ex - px, ay + u * ey - py))
  }
  return best
}

/** Drives a line with the pilot; returns the figures. Every `pictureEvery` m the state is kept (for pictures). */
export function driveLine(ground: Ground, name: string, line: Line, o: DriveOptions, keep?: (t: Truck, s: number) => void): DriveResult {
  const t = new Truck({ ballast: o.ballast ?? 0 })
  const from = o.from ?? 0
  const a = lineAt(line, from + 1), b = lineAt(line, from + 6)
  t.reset(ground, a[0], a[1], Math.atan2(b[1] - a[1], b[0] - a[0]), { assist: o.level ?? Assist.automatic, frontDrive: o.frontDrive ?? 0 })
  const c = t.controls
  c.frontDrive = o.frontDrive ?? 0
  c.locks = o.locks ?? 0
  const pilot = new Pilot(t, line, { kmh: o.kmh, startGear: o.startGear ?? 0, topGear: o.topGear ?? 18, lateral: o.lateral ?? 1.8 })
  const hand = o.makeHand?.(t, pilot) ?? o.hand
  const rec = new Recorder(['t', 's', 'kmh', 'rpm', 'gear', 'off', 'tilt', 'z'])
  const limit = o.seconds ?? 600
  let n = 0, sum = 0, most = 0, offMost = 0, tilt = 0, deepest = 0, stalls = 0, least = Infinity, lifted = 0
  let wasRunning = true, cornerMost = 0, wheelMost = 0
  const leastAt: [number, number, number] = [-1, 0, 0]
  const corner = [0, 0, 0]
  const gears = new Set<number>()
  let nextKeep = 0
  const steps = Math.round(limit / BODY_STEP)
  for (let k = 0; k < steps && !pilot.done; k++) {
    pilot.drive(BODY_STEP)
    hand?.step()
    t.step(ground)
    const kmh = t.speedKmh
    sum += kmh; n++
    most = Math.max(most, kmh)
    if (k > 3000) offMost = Math.max(offMost, pilot.off)
    tilt = Math.max(tilt, t.chassis.tilt)
    deepest = Math.max(deepest, t.chassis.deepest)
    if (wasRunning && !t.engine.running) stalls++
    wasRunning = t.engine.running
    if (t.gearbox.gear) gears.add(t.gearbox.gear)
    if (k > 3000) {
      let off = 0
      for (let i = 0; i < WHEELS; i++) {
        const share = t.chassis.load[i] / t.chassis.staticLoad[i]
        if (share < least) { least = share; leastAt[0] = i; leastAt[1] = pilot.s; leastAt[2] = kmh }
        if (t.chassis.load[i] <= 0) off++
      }
      lifted = Math.max(lifted, off)
    }
    if (k > 3000 && k % 20 === 0 && pilot.s > 8 && pilot.s < line.length - 8) {
      for (const [cx, cz] of CORNERS) {
        t.chassis.toWorld(cx, 0, cz, corner)
        cornerMost = Math.max(cornerMost, offsetFrom(line, pilot.s, corner[0], corner[1]))
      }
      for (const [cx, cz] of WHEEL_WALLS) {
        t.chassis.toWorld(cx, 0, cz, corner)
        wheelMost = Math.max(wheelMost, offsetFrom(line, pilot.s, corner[0], corner[1]))
      }
    }
    if (k % 100 === 0) rec.push(t.time, pilot.s, kmh, t.rpm, t.gearbox.gear, pilot.off, (t.chassis.tilt * 180) / Math.PI, t.chassis.pos[2])
    if (keep && pilot.s >= nextKeep) { keep(t, pilot.s); nextKeep += 150 }
  }
  return {
    name, done: pilot.done, seconds: t.time, metres: pilot.s - from, kmhMean: sum / Math.max(1, n), kmhMost: most, offMost,
    tiltMost: (tilt * 180) / Math.PI, deepest, rescues: t.chassis.rescues, stalls, sea: t.seaResets, rightings: t.rightings,
    leastShare: least, liftedMost: lifted, cornerMost, wheelMost, leastAt, gears: [...gears].sort((x, y) => x - y), rec,
  }
}

/** The long straight, west to east, flat out (Automatic, empty, 8x4). */
export function longStraight(T = island()) {
  return driveLine(T, 'long straight', roadLine(T, 'long_straight'), { kmh: 120, level: Assist.automatic })
}

/** The hill climb to the summit at up to 50 km/h (Automatic, empty, 8x4; laden too). */
export function hillClimb(T = island(), ballast = 0) {
  return driveLine(T, `hill climb${ballast ? ', laden' : ''}`, roadLine(T, 'hill_climb'), { kmh: 50, level: Assist.automatic, ballast })
}

/** The rock crawl's easy line as phase 6 fitted it to the truck: Helped, in L (gears 1 and 2), 8x8, the rear cross-axle locks. */
export function rockCrawl(T = island()) {
  const line = truckLine(T, crawlLines(TERRAIN_DIR).easy).line
  return driveLine(T, 'rock crawl, easy line', makeLine(line), {
    kmh: 4, level: Assist.helped, frontDrive: 1, locks: 2, startGear: 1, topGear: 2, lateral: 0.6, seconds: 300,
  })
}

/** A road end to end (or back), Automatic, empty, 8x4, at up to `kmh`, slowing for its bends: does the truck stay on it? */
export function roadDrive(T: Terrain, road: string, reverse = false, kmh = 25) {
  const r = T.roads.find((x) => x.name === road)!
  let half = Infinity
  for (let k = 0; k < r.n; k++) half = Math.min(half, r.h[k])
  const res = driveLine(T, `${road}${reverse ? ', back' : ''}`, roadLine(T, road, 0, Infinity, reverse), { kmh, level: Assist.automatic, seconds: 400 })
  return { ...res, half, beyond: res.cornerMost - half }
}

/**
 * The town challenge's lap round the block (start at town_west s 20, south, east, north, west, back), each 90° corner taken on
 * an 8 m arc about the kerb corner's own centre: both lanes, as the island has no traffic. At up to 18 km/h (bumps at 20).
 * `cornerMost` and `wheelMost` against the 3.5 m half width say whether it stays off the kerbs.
 */
export function townLap(T = island()) {
  const R = 8
  const pts: number[][] = []
  const straight = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0))
    for (let k = 0; k < n; k++) pts.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n])
  }
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    const n = 16
    for (let k = 0; k < n; k++) { const a = a0 + ((a1 - a0) * k) / n; pts.push([cx + R * Math.cos(a), cy + R * Math.sin(a)]) }
  }
  const W = -440, E = -320, N = -270, S = -390, h = Math.PI / 2
  straight(W, -290, W, S + R)
  arc(W + R, S + R, Math.PI, Math.PI + h)
  straight(W + R, S, E - R, S)
  arc(E - R, S + R, -h, 0)
  straight(E, S + R, E, N - R)
  arc(E - R, N - R, 0, h)
  straight(E - R, N, W + R, N)
  arc(W + R, N - R, h, Math.PI)
  straight(W, N - R, W, -295)
  pts.push([W, -295])
  const res = driveLine(T, 'town lap', makeLine(pts), { kmh: 18, level: Assist.automatic, seconds: 300 })
  return { ...res, half: 3.5, beyond: res.cornerMost - 3.5 }
}

/** The forest trail through its mud and puddles (s 100 to 1,200 m: four mud holes, four puddles), 8x8, Automatic, up to 30 km/h. */
export function forestMud(T = island()) {
  return driveLine(T, 'forest trail mud', roadLine(T, 'forest_trail', 100, 1200), { kmh: 30, level: Assist.automatic, frontDrive: 1 })
}

// ---------------------------------------------------------------------------------------------------------------------
// Where the truck does not fit
// ---------------------------------------------------------------------------------------------------------------------

/** The truck's tightest turn at its bogie's middle, m (steering.ts: the inner front wheel at 45°, about the bogie's middle). */
export const TIGHTEST = (AXLE_Z[0] - GEOMETRY.bogieZ) / Math.tan((45 * Math.PI) / 180) + 1.0

export interface Misfit {
  where: string
  at: [number, number]
  what: string
}

/**
 * The places where the truck does not fit as drawn: bends tighter than its turn (at the bogie's middle, with its front
 * swinging wide), carriageways narrower than it and its swing, and the challenges whose rules or gates are for a car.
 * Geometry only (the drives above say where it does go).
 */
export function misfits(T = island()): Misfit[] {
  const out: Misfit[] = []
  const swing = AXLE_Z[0] + GEOMETRY.frontOverhang - GEOMETRY.bogieZ
  for (const r of T.roads) {
    const line = makeLine(Array.from({ length: r.n }, (_, k) => [r.x[k], r.y[k]]))
    let worst = Infinity, at = 0
    for (let b = 4; b < line.length - 4; b += 2) {
      const k = Math.abs(curvatureAt(line, b))
      if (k > 0 && 1 / k < worst) { worst = 1 / k; at = b }
    }
    // The carriageway: the narrowest half width along it.
    let half = Infinity
    for (let k = 0; k < r.n; k++) half = Math.min(half, r.h[k])
    // On a bend of radius R the front corner sweeps out to sqrt((R + w/2)² + swing²) − R beyond the middle; the inner rear
    // corner cuts in to R − w/2 … the width the truck needs there.
    const R = worst
    const need = Number.isFinite(R) ? Math.hypot(R + GEOMETRY.width / 2, swing) - (R - GEOMETRY.width / 2) : GEOMETRY.width
    const p = lineAt(line, at)
    if (R < TIGHTEST) out.push({ where: r.name, at: [p[0], p[1]], what: `bend of ${R.toFixed(1)} m at ${at.toFixed(0)} m along: tighter than the truck's ${TIGHTEST.toFixed(1)} m; it needs to back up and turn again` })
    else if (need > 2 * half + 1.6) out.push({ where: r.name, at: [p[0], p[1]], what: `bend of ${R.toFixed(1)} m at ${at.toFixed(0)} m: the truck sweeps ${need.toFixed(1)} m, the road is ${(2 * half).toFixed(1)} m with its shoulders` })
    if (2 * half < GEOMETRY.width + 0.6) out.push({ where: r.name, at: [r.x[0], r.y[0]], what: `carriageway ${(2 * half).toFixed(1)} m: under the truck's ${GEOMETRY.width} m and a little room` })
  }
  // The challenges: the rules written for the car (phase 8 gives the truck its own where it needs them).
  for (const f of T.features as unknown as { kind: string, name: string, rule: string, params: Record<string, unknown>, start?: { a: number[] } }[]) {
    if (f.kind !== 'challenge') continue
    const why = CAR_RULES[f.rule]
    if (why) out.push({ where: `challenge ${f.name}`, at: f.start ? [f.start.a[0], f.start.a[1]] : [0, 0], what: why })
  }
  return out
}

/**
 * The challenges whose rule, as written, is the car's: what of it does not fit the truck (phase 7 step 5; by reading the
 * rules against the truck and by the drives above). Those not listed fit as they are: the hill start ramp (4 m between its
 * walls; 15 %; the hold and the 0.2 m roll-back are the hill start's), the skid pad (40 km/h on 40 m is 0.31 g, the truck tips
 * past 0.9 g), the switchbacks and the town (driven: the tyres stay 0.5 m and more inside the kerbs, the bumper swings up to
 * 0.17 m over them; the town's corners take both lanes) and the slalom's road.
 */
const CAR_RULES: Record<string, string> = {
  no_bump_stop: 'the rule counts the car\'s bump-stop hits; the truck\'s axles meet their stops differently (leaf springs, axle travel): it needs its own count',
  rock_crossing: 'the drawn line is the car\'s and the truck does not fit it as drawn (phase 6); it crosses on phase 6\'s easy line, fitted to it (about 110 s, under the 150 s limit, no grounding)',
  hill_climb: 'the rule is the car\'s coolant at 105 °C; the truck has no coolant model and needs its own rule (no stall alone, or the clutch\'s heat)',
  descent: 'the rule is the car\'s front discs at 150 °C; the truck has drums (brakes.ts heats them): it needs a drum limit',
  gear_top_speeds: 'the rule reads the car\'s gears; the truck has 18 and a 90 km/h limiter: it needs its own table',
  target_time: 'the target (120 s over 1,176 m, 35 km/h) is the car\'s; the truck took 124 s for 1,096 m asked 30 km/h on the trail\'s 4.5 m and 28 m bends',
}
