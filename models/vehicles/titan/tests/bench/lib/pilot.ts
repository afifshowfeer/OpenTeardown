/**
 * A scripted driver for the whole truck (phase 7): follows a line (world x, y points) at a speed, as a driver would, working
 * only the Controls. Steering by pure pursuit from the bogie's middle (the turning centre's line), the steering law of
 * steering.ts turned round; speed by the accelerator and the brake, slowed for the bends ahead. At Helped it chooses the
 * gears as a good driver does (the lever, range switch and splitter button; the assist works the clutch and the revs); at
 * Automatic it only puts the selector in Drive; at Real it is not used (the gearbox benches have their own drivers).
 * Used by the scripted drives on the island and the fuzz driver. No 3D code.
 */

import { AXLE_Z, GEOMETRY } from '../../../src/spec.ts'
import { Assist, Launch, Phase, pedalFor, rpmAt } from '../../../src/sim/assists.ts'
import { selection, slotTarget } from '../../../src/sim/shifter.ts'
import type { Truck } from '../../../src/sim/truck.ts'

export interface Line {
  x: Float64Array
  y: Float64Array
  /** Distance along the line at each point, m. */
  s: Float64Array
  length: number
}

/** A line from points [x, y, …]; a point every metre or so is best. */
export function makeLine(points: readonly (readonly number[])[]): Line {
  const n = points.length
  const x = new Float64Array(n), y = new Float64Array(n), s = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    x[k] = points[k][0]
    y[k] = points[k][1]
    if (k > 0) s[k] = s[k - 1] + Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1])
  }
  return { x, y, s, length: s[n - 1] }
}

/** The line's point at distance b along it: [x, y, tx, ty] into `out`. */
export function lineAt(L: Line, b: number, out: number[] = [0, 0, 0, 0]) {
  const n = L.x.length
  let lo = 0, hi = n - 1
  if (b <= 0) hi = 1
  else if (b >= L.length) lo = n - 2
  else {
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (L.s[m] <= b) lo = m
      else hi = m
    }
  }
  const k = Math.max(1, lo + 1)
  const ex = L.x[k] - L.x[k - 1], ey = L.y[k] - L.y[k - 1], len = Math.hypot(ex, ey) || 1e-9
  const f = (b - L.s[k - 1]) / len
  out[0] = L.x[k - 1] + f * ex
  out[1] = L.y[k - 1] + f * ey
  out[2] = ex / len
  out[3] = ey / len
  return out
}

/** The line's curvature at b (1/m, signed: positive turning left), over ±4 m. */
export function curvatureAt(L: Line, b: number) {
  const a = lineAt(L, b - 4, [0, 0, 0, 0]), c = lineAt(L, b + 4, [0, 0, 0, 0])
  const turn = Math.atan2(a[2] * c[3] - a[3] * c[2], a[2] * c[2] + a[3] * c[3])
  return turn / 8
}

export interface PilotOptions {
  /** Speed wanted, km/h. */
  kmh: number
  /** Sideways acceleration allowed in bends, m/s² (*provisional* 1.8: a truck driver's comfort). */
  lateral?: number
  /** Braking allowed for a bend or the end ahead, m/s². */
  decel?: number
  /** Gears the Helped driver keeps to (most), e.g. 10 for low range only. */
  topGear?: number
  /** Least gear a Helped driver pulls away in (default by load and slope, as Automatic's). */
  startGear?: number
}

export class Pilot {
  readonly truck: Truck
  line: Line
  readonly o: Required<PilotOptions>
  /** Distance along the line now, m; how far off it, m. */
  s = 0
  off = 0
  private k0 = 0
  private integral = 0
  private readonly p = [0, 0, 0]
  private readonly q = [0, 0, 0, 0]
  private wish = 0
  /** Holding the truck on the foot brake at rest until a gear is in and the clutch bites (a hill start's footwork). */
  private held = true
  /** Set when the pilot wants to stop (the end, or a script's say). */
  stopping = false

  constructor(truck: Truck, line: Line, o: PilotOptions) {
    this.truck = truck
    this.line = line
    this.o = { lateral: 1.8, decel: 2.0, topGear: 18, startGear: 0, ...o }
    this.find()
  }

  /** The truck's place along the line (the bogie's middle), searched near the last. */
  private find(wide = false) {
    const L = this.line, t = this.truck
    t.chassis.toWorld(0, 0, GEOMETRY.bogieZ, this.p)
    const px = this.p[0], py = this.p[1]
    let best = Infinity
    const from = wide ? 0 : Math.max(0, this.k0 - 20), to = wide ? L.x.length - 1 : Math.min(L.x.length - 1, this.k0 + 60)
    for (let k = from; k < to; k++) {
      const ax = L.x[k], ay = L.y[k], ex = L.x[k + 1] - ax, ey = L.y[k + 1] - ay
      const e2 = ex * ex + ey * ey || 1e-9
      const u = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / e2))
      const d = Math.hypot(ax + u * ex - px, ay + u * ey - py)
      if (d < best) { best = d; this.s = L.s[k] + u * Math.sqrt(e2); this.k0 = k }
    }
    this.off = best
  }

  /** Done: within 3 m of the line's end. */
  get done() { return this.s > this.line.length - 3 }

  /** A new line, from where the truck is. */
  setLine(line: Line) {
    this.line = line
    this.k0 = 0
    this.find(true)
  }

  /** One body step's controls. Call before `truck.step`. */
  drive(h: number) {
    const t = this.truck, c = t.controls, ch = t.chassis
    this.find()
    const v = t.speed
    // Steering: a point ahead, the radius that reaches it, the wheel for that radius.
    const ahead = Math.max(5, 0.9 * Math.abs(v)) + Math.abs(GEOMETRY.bogieZ)
    const a = lineAt(this.line, this.s + ahead, this.q)
    const dx = a[0] - this.p[0], dy = a[1] - this.p[1]
    const ang = Math.atan2(dy, dx) - ch.heading
    const al = Math.atan2(Math.sin(ang), Math.cos(ang))
    const curvature = (2 * Math.sin(al)) / Math.max(1, Math.hypot(dx, dy))
    const R = 1 / Math.max(1e-6, Math.abs(curvature))
    const inner = Math.atan((AXLE_Z[0] - GEOMETRY.bogieZ) / Math.max(1e-3, R - 1.0))
    c.steer = Math.sign(curvature) * Math.min(1, inner / ((45 * Math.PI) / 180))
    // Speed: the wish, the bends ahead, the end.
    let want = this.o.kmh / 3.6
    for (let b = 0; b <= 60; b += 5) {
      const k = Math.abs(curvatureAt(this.line, this.s + b))
      const vb = Math.sqrt(this.o.lateral / Math.max(1e-4, k))
      // From here to there at `decel`.
      want = Math.min(want, Math.sqrt(vb * vb + 2 * this.o.decel * b))
    }
    const left = this.line.length - this.s - 3
    want = Math.min(want, Math.sqrt(Math.max(0, 2 * this.o.decel * left)))
    if (this.stopping) want = 0
    const err = want - v
    this.integral = Math.max(-0.3, Math.min(0.6, this.integral + 0.04 * err * h))
    let thr = 0.25 * err + this.integral
    let brk = 0
    if (err < -0.8) {
      brk = Math.min(1, -0.3 * (err + 0.8))
      thr = 0
      this.integral = Math.min(this.integral, 0)
    }
    // Too fast with the foot off: the engine brake's stalk to full, as a truck driver holds speed downhill.
    c.engineBrake = err < -0.3 && thr <= 0.02 ? 3 : 0
    if (want < 0.05 && Math.abs(v) < 0.3) {
      brk = 0.4
      thr = 0
    }
    // At rest or rolling back without a gear: the foot brake holds the truck, and lets go only when a gear is in and the
    // clutch has bitten (as hillStart does); rolling back unasked, the brake at once (a driver would).
    const box = t.gearbox
    if (Math.abs(v) < 0.3 && (box.gear === 0 || !box.main.engaged)) this.held = true
    if (this.held) {
      const bitten = box.gear !== 0 && box.main.engaged && t.clutchPedal <= pedalFor(0.25)
      if (bitten || want < 0.05) this.held = false
      else brk = Math.max(brk, 0.5)
    }
    if (v < -0.3 && want > 0.05) brk = Math.max(brk, 0.6)
    c.throttle = Math.max(0, Math.min(1, thr))
    c.brake = brk
    c.parkBrake = 0
    // A stalled engine: the key turned and held until it runs (a driver's hand).
    c.key = t.engine.running ? 1 : 2
    if (c.assist === Assist.automatic) {
      c.leverX = 0
      c.leverY = 1
      c.leverForce = 0
    } else if (c.assist === Assist.helped) this.gears()
  }

  /** The Helped driver's gears: up at 1,750 rpm (skipping when light), down below 1,000, a start gear at rest. */
  private gears() {
    const t = this.truck, c = t.controls, box = t.gearbox, as = t.assists
    if (as.phase !== Phase.idle) return
    const v = Math.abs(t.speed)
    const g = box.gear
    const start = this.o.startGear || as.startGear(t, 1)
    // At rest in a gear well above the starting gear (a forced gear, a stop without changing down): down to it first.
    const tooHigh = v < 0.5 && (g > start + 1 || g < 0)
    // Not while the clutch is still letting in (the revs are the slipping engine's, not the road's).
    if (box.gear !== 0 && as.launch !== Launch.locked && !tooHigh) return
    let next = this.wish || g
    if ((g === 0 && box.neutral) || tooHigh) {
      // In neutral: the gear already asked for (the box passes through neutral in a shift), else the start gear.
      next = tooHigh ? start : this.wish || start
    } else if (g > 0) {
      const rpm = t.rpm
      // Up by the revs the road gives in this gear: while the clutch slips at a launch the engine's own run ahead.
      if (Math.min(rpm, rpmAt(g, v)) > 1750 && g < this.o.topGear) {
        next = g + 1
        for (let k = g + 2; k <= Math.min(this.o.topGear, g + 3); k++) if (rpmAt(k, v) > 1250 && c.throttle < 0.7) next = k
      } else if (rpm < 1000 && g > 1 && v > 1) {
        next = g - 1
        for (let k = g - 1; k >= 1; k--) { next = k; if (rpmAt(k, v) >= 1350) break }
      } else next = g
    }
    if (next === g && g !== 0) {
      c.leverForce = 0
      this.wish = 0
      return
    }
    this.wish = next
    const sel = selection(next)
    const slot = slotTarget(sel.main)
    c.range = sel.range
    c.split = sel.split
    if (sel.main !== box.main.gear || !box.main.engaged) {
      c.leverX = slot.x
      c.leverY = slot.y
      c.leverForce = 1
    } else c.leverForce = 0
  }
}
