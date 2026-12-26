/**
 * A scripted driver for headless runs on the island (tests, tools): follows a path made of roads.json centre lines,
 * keeping right, by pure pursuit; holds a speed (a figure or a function of distance, eased for bends) with throttle
 * and brakes; starts the engine, feeds the clutch in from rest, changes gear on the revs and keeps the clutch down
 * when slowing to a stop so the engine does not stall. Drives a `TestDrive` through its `inputs`, like a player.
 * No 3D code.
 */

import type { DriveInputs, TestDrive } from './testDrive.ts'
import type { Gear } from './drivetrain.ts'
import { steer } from './steering.ts'
import type { RoadsJson } from '@openteardown/drive/world/terrainTypes.ts'

/** A driving line: points about 1 m apart, with their arc length and curvature (1/m, + turning left). */
export interface Path { x: Float64Array; y: Float64Array; s: Float64Array; k: Float64Array; length: number }

/**
 * The driving line along `legs` (road names in roads.json; `-name` drives that road backwards), `offset` metres to
 * the left of each centre line (negative keeps right: −width/4 is the middle of the right-hand lane), or a function
 * of the distance along the path.
 */
export function roadPath(roads: RoadsJson, legs: string[], offset: number | ((s: number) => number) = 0): Path {
  const xs: number[] = [], ys: number[] = []
  for (const leg of legs) {
    const back = leg.startsWith('-')
    const road = roads.roads.find((r) => r.name === (back ? leg.slice(1) : leg))
    if (!road) throw new Error(`no road ${leg}`)
    const pts = back ? [...road.points].reverse() : road.points
    for (const p of pts) {
      if (xs.length && Math.hypot(p[0] - xs[xs.length - 1], p[1] - ys[ys.length - 1]) < 0.3) continue
      xs.push(p[0]); ys.push(p[1])
    }
  }
  return makePath(xs, ys, offset)
}

/** A path through the points (x, y), shifted `offset` to the left. */
export function makePath(xs: number[], ys: number[], offset: number | ((s: number) => number) = 0): Path {
  const n = xs.length
  const s0 = new Float64Array(n)
  for (let i = 1; i < n; i++) s0[i] = s0[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1])
  const x = new Float64Array(n), y = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1)
    const tx = xs[b] - xs[a], ty = ys[b] - ys[a]
    const l = Math.hypot(tx, ty) || 1
    const o = typeof offset === 'number' ? offset : offset(s0[i])
    x[i] = xs[i] - (ty / l) * o
    y[i] = ys[i] + (tx / l) * o
  }
  const s = new Float64Array(n)
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1])
  // Curvature from the heading change over ±3 points.
  const k = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3), m = i
    if (b - a < 2 || m === a || m === b) continue
    const h1 = Math.atan2(y[m] - y[a], x[m] - x[a]), h2 = Math.atan2(y[b] - y[m], x[b] - x[m])
    let d = h2 - h1
    if (d > Math.PI) d -= 2 * Math.PI
    if (d < -Math.PI) d += 2 * Math.PI
    k[i] = d / ((s[b] - s[a]) / 2)
  }
  return { x, y, s, k, length: s[n - 1] }
}

/** Index of the path point at or before arc length s. */
function indexAt(p: Path, s: number): number {
  let lo = 0, hi = p.s.length - 1
  if (s <= 0) return 0
  if (s >= p.length) return hi - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (p.s[m] <= s) lo = m
    else hi = m
  }
  return lo
}

/** The point at arc length s and the path's heading there (radians from +X towards +Y). */
export function pointAt(p: Path, s: number): { x: number; y: number; heading: number } {
  const i = indexAt(p, s)
  const j = Math.min(i + 1, p.x.length - 1)
  const t = p.s[j] > p.s[i] ? Math.max(0, Math.min(1, (s - p.s[i]) / (p.s[j] - p.s[i]))) : 0
  return { x: p.x[i] + t * (p.x[j] - p.x[i]), y: p.y[i] + t * (p.y[j] - p.y[i]), heading: Math.atan2(p.y[j] - p.y[i], p.x[j] - p.x[i]) }
}

/** Arc length of the point of the path nearest (x, y), searched from `hint` −5 to +30 m. */
export function nearestS(p: Path, x: number, y: number, hint: number): number {
  const i0 = indexAt(p, hint - 5), i1 = indexAt(p, hint + 30) + 1
  let best = hint, bestD = Infinity
  for (let i = i0; i < i1 && i + 1 < p.x.length; i++) {
    const bx = p.x[i + 1] - p.x[i], by = p.y[i + 1] - p.y[i]
    const l2 = bx * bx + by * by
    let t = l2 > 0 ? ((x - p.x[i]) * bx + (y - p.y[i]) * by) / l2 : 0
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const d = Math.hypot(x - p.x[i] - t * bx, y - p.y[i] - t * by)
    if (d < bestD) { bestD = d; best = p.s[i] + t * (p.s[i + 1] - p.s[i]) }
  }
  return best
}

export interface AutoDriveOptions {
  /** Speed wanted, km/h: a figure, or one by distance along the path. Bends lower it (`lateral`). */
  speedKmh: number | ((s: number) => number)
  /** Stay in this gear (no changes); else gears change on the revs. */
  gear?: Gear
  upshiftRpm?: number
  downshiftRpm?: number
  /** Revs held while feeding the clutch in from rest. */
  launchRpm?: number
  /** Largest sideways acceleration taken in bends, m/s², and the braking planned for them, m/s². */
  lateral?: number
  decel?: number
}

type Phase = 'off' | 'launch' | 'drive' | 'shift' | 'engage' | 'coast'

export class AutoDrive {
  readonly td: TestDrive
  readonly path: Path
  readonly options: Required<Omit<AutoDriveOptions, 'gear'>> & { gear?: Gear }
  /** Distance along the path, m, and how far the car is off it, m (+ left). */
  s = 0
  offPath = 0
  phase: Phase = 'off'
  /** Speed being aimed for now, km/h. */
  target = 0
  /** Pedals or steering forced over the driver's own (for example `{ brake: 1, clutch: 1 }` for a stop). */
  override: Partial<DriveInputs> = {}
  private maxDelta: number
  private integral = 0
  private timer = 0
  private nextGear: Gear = 1

  constructor(td: TestDrive, path: Path, options: AutoDriveOptions) {
    this.td = td
    this.path = path
    this.options = { upshiftRpm: 5600, downshiftRpm: 1700, launchRpm: 2200, lateral: 3.5, decel: 3, ...options }
    const g = td.vehicle.geometry.steering
    const lock = steer(g, g.maxTurns * 2 * Math.PI)
    this.maxDelta = (Math.abs(lock.left) + Math.abs(lock.right)) / 2
    this.s = nearestS(path, td.frame.position[0], td.frame.position[1], 0)
  }

  /** Puts the car at rest on the path at arc length s, facing along it. */
  place(s: number) {
    const p = pointAt(this.path, s)
    this.td.reset(p.x, p.y, p.heading)
    this.s = s
  }

  /** Starts the engine (clutch down, brake on), as a player would: 2.5 s of simulated time. */
  startEngine() {
    const td = this.td
    td.inputs.clutch = 1
    td.inputs.brake = 0.8
    td.inputs.throttle = 0
    if (td.frame.engine !== 'running') {
      td.ignition()
      td.advance(2.5)
    }
    this.phase = 'launch'
    this.engageGear(this.options.gear ?? 1)
    td.inputs.clutch = 0.8
  }

  /** At rest on the path at s, engine running, then set rolling at `kmh` in `gear` (clutch up, engine matched). */
  rollingStart(s: number, kmh: number, gear: Gear = this.options.gear ?? 1) {
    const td = this.td
    this.place(s)
    td.inputs.clutch = 1
    td.inputs.brake = 0.8
    if (td.frame.engine !== 'running') {
      td.ignition()
      td.advance(2.5)
    }
    this.place(s)
    td.selectGear(gear)
    td.inputs.clutch = 0
    td.inputs.brake = 0
    td.selectGear(gear) // syncs the pedals, so setSpeed matches the engine to the wheels
    td.setSpeed(kmh / 3.6)
    this.phase = 'drive'
  }

  private engageGear(g: Gear) {
    this.td.inputs.clutch = 1
    this.td.selectGear(g)
  }

  /** The speed to aim for at the car's place: the wish, lowered ahead of bends so the car can brake for them. */
  private wanted(): number {
    const o = this.options
    const wish = (s: number) => (typeof o.speedKmh === 'number' ? o.speedKmh : o.speedKmh(s)) / 3.6
    let v = wish(this.s)
    for (let d = 0; d <= 80; d += 4) {
      const s = this.s + d
      if (s > this.path.length) break
      const k = Math.abs(this.path.k[indexAt(this.path, s)])
      const bend = k > 1e-4 ? Math.sqrt(o.lateral / k) : Infinity
      const ahead = Math.min(bend, wish(s))
      v = Math.min(v, Math.sqrt(ahead * ahead + 2 * o.decel * d))
    }
    return v * 3.6
  }

  /** One control step of `dt` seconds: steering, pedals, gears; then the simulation runs `dt`. */
  step(dt: number) {
    const td = this.td
    const fr = td.frame
    const inp = td.inputs
    const o = this.options
    const x = fr.position[0], y = fr.position[1]
    this.s = nearestS(this.path, x, y, this.s)
    const v = fr.speed

    // Steering: pure pursuit on a point a speed-dependent distance ahead.
    const look = Math.max(4, Math.min(25, 3 + 0.6 * Math.abs(v)))
    const p = pointAt(this.path, Math.min(this.path.length, this.s + look))
    const c = Math.cos(fr.heading), sn = Math.sin(fr.heading)
    const dx = p.x - x, dy = p.y - y
    const left = -dx * sn + dy * c
    const ld2 = dx * dx + dy * dy
    const here = pointAt(this.path, this.s)
    this.offPath = -(x - here.x) * Math.sin(here.heading) + (y - here.y) * Math.cos(here.heading)
    const delta = Math.atan((2.55 * 2 * left) / Math.max(ld2, 1))
    inp.steer = Math.max(-1, Math.min(1, delta / this.maxDelta))

    // Speed: PI on throttle, proportional braking.
    this.target = this.wanted()
    const err = this.target / 3.6 - v
    this.integral = Math.max(-0.5, Math.min(0.6, this.integral + err * dt * 0.08))
    let throttle = Math.max(0, Math.min(1, 0.08 + 0.35 * err + this.integral))
    let brake = err < -0.2 ? Math.min(1, 0.6 * (-err - 0.1)) : 0
    if (brake > 0) this.integral = Math.min(this.integral, 0) // no throttle wound up while braking
    if (this.target < 0.5 && Math.abs(v) < 1) { brake = Math.max(brake, 0.5); throttle = 0 }

    const rpm = fr.rpm
    const gear = fr.gear
    const fixed = o.gear !== undefined
    switch (this.phase) {
      case 'off':
        this.startEngine()
        break
      case 'launch': {
        // Hold the revs near launchRpm with the clutch, until it is fully up. Already at the wanted speed (rolling
        // downhill below idle speed in first, say), it slips the clutch on a light throttle and keeps braking.
        if (v < this.target / 3.6 - 0.3) {
          throttle = Math.max(throttle, 0.35)
          brake = 0
        } else throttle = Math.max(Math.min(throttle, 0.15), 0.1)
        const e = (rpm - o.launchRpm) / 1000
        inp.clutch = Math.max(0, Math.min(1, inp.clutch - e * 1.5 * dt - (rpm > o.launchRpm ? 0.1 * dt : 0)))
        if (inp.clutch <= 0) this.phase = 'drive'
        if (this.target < 1) { inp.clutch = 1; this.phase = 'coast' }
        break
      }
      case 'drive':
        inp.clutch = 0
        if (fr.engine !== 'running') { this.phase = 'off'; break }
        if (gear !== 'N' && rpm < 950) { this.phase = this.target > 2 ? 'launch' : 'coast'; inp.clutch = this.target > 2 ? 0.6 : 1; break }
        if (!fixed && typeof gear === 'number') {
          if (rpm > o.upshiftRpm && gear < 5) this.shift((gear + 1) as Gear)
          else if (rpm < o.downshiftRpm && gear > 1) this.shift((gear - 1) as Gear)
        }
        break
      case 'shift':
        inp.clutch = 1
        throttle = 0
        this.timer -= dt
        if (this.timer <= 0) { td.selectGear(this.nextGear); this.phase = 'engage'; this.timer = 0.3 }
        break
      case 'engage':
        this.timer -= dt
        inp.clutch = Math.max(0, this.timer / 0.3)
        if (this.timer <= 0) { inp.clutch = 0; this.phase = 'drive' }
        break
      case 'coast':
        inp.clutch = 1
        throttle = 0
        if (fr.engine !== 'running') { this.phase = 'off'; break }
        if (this.target > 2) {
          if (!fixed && Math.abs(v) < 4 && gear !== 1) td.selectGear(1)
          this.phase = 'launch'
          inp.clutch = 0.8
        }
        break
    }
    inp.throttle = throttle
    inp.brake = brake
    Object.assign(inp, this.override)
    td.update(dt)
  }

  private shift(g: Gear) {
    this.nextGear = g
    this.phase = 'shift'
    this.timer = 0.2
  }

  /** Drives until the end of the path (or `untilS`), or `maxSeconds`; calls `each` after every step. */
  drive(untilS: number, maxSeconds: number, dt = 1 / 60, each?: () => void) {
    const t0 = this.td.time
    while (this.s < Math.min(untilS, this.path.length - 1) && this.td.time - t0 < maxSeconds) {
      this.step(dt)
      each?.()
    }
  }
}
