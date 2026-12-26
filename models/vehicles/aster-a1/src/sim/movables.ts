/**
 * Things light enough for the car to knock over (world revamp 6.6): the cones of the skid pad and the slalom, the photocell
 * stands. Each is one simple rigid body: points round its foot and its top that rest on the ground, and a row of balls up
 * its middle that the car's body and wheels push. The car feels nothing of it (a cone weighs 3 kg). One that has not been
 * hit costs a distance check; at most `AWAKE` move at once. No 3D code; nothing here allocates after it is made.
 *
 * Build axes (X east, Y north, Z up). Quaternions are (w, x, y, z).
 */

import type { Ground, MovableSpec } from '@openteardown/drive/world/ground.ts'
import type { Vehicle } from './vehicle.ts'

export const AWAKE = 16
/** Numbers per thing in `place`: x, y, z of the middle of its foot, then its turn (w, x, y, z). */
export const PLACE = 7

const STEP = 0.002 // s: every second body step
const G = 9.81
const BOUNCE = 0.15 // off the ground
const CAR_BOUNCE = 0.35 // off the bumper
/** How much the bumper's face turns outwards per metre from the car's middle: things go off to the side, not along in front. */
const NOSE = 0.9
const GRIP = 0.55 // rubber foot on the ground
const CAR_GRIP = 0.15
const REST = 0.35 // s of hardly moving before it sleeps
const ROUNDS = 4 // passes over the contacts a step

/**
 * The car as boxes, car frame (X left, Y up, Z forward): x from, to, y from, to, z from, to. The body, the bumpers that
 * stand proud of it above knee height (so a cone is tipped over, not slid along), then four wheels.
 */
const BOXES = [
  [-0.86, 0.86, 0.19, 1.3, -1.8, 1.75],
  [-0.8, 0.8, 0.36, 0.8, -2.02, 2.05],
  ...[[0.765, 1.275], [-0.765, 1.275], [0.765, -1.275], [-0.765, -1.275]].map(([x, z]) => [x - 0.1, x + 0.1, 0.01, 0.6, z - 0.28, z + 0.28]),
]
const NEAR = 3.2 // m from the car's middle: nothing further is touched

/** One contact's work: where it is from the centre of mass, its normal, the other side's velocity there. */
const c = { rx: 0, ry: 0, rz: 0, nx: 0, ny: 0, nz: 0, ux: 0, uy: 0, uz: 0 }

export class Movables {
  readonly specs: MovableSpec[]
  readonly count: number
  /** Where each stands or lies, PLACE numbers a thing. */
  readonly place: Float64Array
  /** Where each stands at the start, the same way. */
  readonly home: Float64Array
  /** 1 once it has been hit, since the last reset. */
  readonly moved: Uint8Array
  /** How many have been hit since the car was made (never goes down): for the sound. */
  hits = 0
  awake = 0

  private readonly vel: Float64Array
  private readonly omega: Float64Array // world axes, rad/s
  private readonly still: Float64Array
  private readonly active: Uint8Array
  private readonly since: Float64Array
  private readonly R = new Float64Array(9)
  private readonly origin = new Float64Array(3)
  private clock = 0
  private time = 0

  constructor(specs: MovableSpec[]) {
    const n = specs.length
    this.specs = specs
    this.count = n
    this.place = new Float64Array(n * PLACE)
    this.home = new Float64Array(n * PLACE)
    specs.forEach((s, i) => this.home.set([s.x, s.y, s.z, 1, 0, 0, 0], i * PLACE))
    this.vel = new Float64Array(n * 3)
    this.omega = new Float64Array(n * 3)
    this.still = new Float64Array(n)
    this.since = new Float64Array(n)
    this.moved = new Uint8Array(n)
    this.active = new Uint8Array(n)
    this.reset()
  }

  /** Everything back on its place, upright. */
  reset() {
    this.place.set(this.home)
    this.vel.fill(0)
    this.omega.fill(0)
    this.moved.fill(0)
    this.active.fill(0)
    this.awake = 0
  }

  /** One body step (1 ms) of the car: whatever it touches wakes up, and what is awake moves on. */
  step(h: number, car: Vehicle, ground: Ground) {
    if (this.count === 0) return
    this.clock += h
    if (this.clock < STEP * 0.999) return
    const dt = this.clock
    this.clock = 0
    this.time += dt
    car.origin(this.origin)
    for (let i = 0; i < this.count; i++) {
      const o = i * PLACE
      const dx = this.place[o] - car.pos[0], dy = this.place[o + 1] - car.pos[1]
      const near = dx * dx + dy * dy < NEAR * NEAR
      if (!this.active[i]) {
        if (!near || !this.touched(i, car)) continue
        this.wake(i)
      }
      this.move(i, dt, near ? car : null, ground)
    }
  }

  private wake(i: number) {
    if (this.awake >= AWAKE) {
      // The one awake longest stays where it has got to.
      let first = -1
      for (let k = 0; k < this.count; k++) if (this.active[k] && (first < 0 || this.since[k] < this.since[first])) first = k
      this.sleep(first)
    }
    if (!this.moved[i]) this.hits++
    this.moved[i] = this.active[i] = 1
    this.since[i] = this.time
    this.still[i] = 0
    this.awake++
  }

  private sleep(i: number) {
    this.active[i] = 0
    this.awake--
    for (let k = 0; k < 3; k++) this.vel[i * 3 + k] = this.omega[i * 3 + k] = 0
  }

  private matrix(i: number) {
    const o = i * PLACE, p = this.place, R = this.R
    const w = p[o + 3], x = p[o + 4], y = p[o + 5], z = p[o + 6]
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y)
    R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x)
    R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y)
  }

  /** Whether any of the balls up its middle is in the car. */
  private touched(i: number, car: Vehicle): boolean {
    this.matrix(i)
    const s = this.specs[i], o = i * PLACE, R = this.R
    for (let k = 0; k < s.balls.length; k += 2) {
      const u = s.balls[k]
      const x = this.place[o] + R[2] * u, y = this.place[o + 1] + R[5] * u, z = this.place[o + 2] + R[8] * u
      for (let b = 0; b < BOXES.length; b++) if (this.intoCar(b, car, x, y, z, s.balls[k + 1]) > 0) return true
    }
    return false
  }

  /** How deep a ball is in a box of the car; fills c's normal (out of the car). */
  private intoCar(b: number, car: Vehicle, x: number, y: number, z: number, radius: number): number {
    const box = BOXES[b], Q = car.R
    const dx = x - this.origin[0], dy = y - this.origin[1], dz = z - this.origin[2]
    const lx = Q[0] * dx + Q[3] * dy + Q[6] * dz, ly = Q[1] * dx + Q[4] * dy + Q[7] * dz, lz = Q[2] * dx + Q[5] * dy + Q[8] * dz
    const px = lx < box[0] ? box[0] : lx > box[1] ? box[1] : lx
    const py = ly < box[2] ? box[2] : ly > box[3] ? box[3] : ly
    const pz = lz < box[4] ? box[4] : lz > box[5] ? box[5] : lz
    let nx = lx - px, ny = ly - py, nz = lz - pz
    const d = Math.sqrt(nx * nx + ny * ny + nz * nz)
    let depth: number
    if (d > 1e-9) {
      if (d >= radius) return 0
      nx /= d; ny /= d; nz /= d
      depth = radius - d
    } else {
      // Its middle is inside: out through the nearest side or end (never up or down through the car).
      const side = lx > (box[0] + box[1]) / 2 ? box[1] - lx : lx - box[0], end = lz > (box[4] + box[5]) / 2 ? box[5] - lz : lz - box[4]
      nx = ny = nz = 0
      if (side < end) nx = lx > (box[0] + box[1]) / 2 ? 1 : -1
      else nz = lz > (box[4] + box[5]) / 2 ? 1 : -1
      depth = radius + Math.min(side, end)
    }
    // The bumpers are rounded in plan.
    if (b < 2 && (nz > 0.6 || nz < -0.6)) {
      const turned = Math.sqrt(nx * nx + ny * ny + nz * nz + 2 * nx * NOSE * lx + (NOSE * lx) ** 2)
      nx = (nx + NOSE * lx) / turned; ny /= turned; nz /= turned
    }
    c.nx = Q[0] * nx + Q[1] * ny + Q[2] * nz
    c.ny = Q[3] * nx + Q[4] * ny + Q[5] * nz
    c.nz = Q[6] * nx + Q[7] * ny + Q[8] * nz
    return depth
  }

  /** An impulse that stops the thing going into what it touches at `c`, with friction; `depth` m in already. */
  private push(i: number, depth: number, grip: number, bounce: number, dt: number) {
    const v = this.vel, w = this.omega, a = i * 3
    const { rx, ry, rz, nx, ny, nz } = c
    const vx = v[a] + w[a + 1] * rz - w[a + 2] * ry - c.ux
    const vy = v[a + 1] + w[a + 2] * rx - w[a] * rz - c.uy
    const vz = v[a + 2] + w[a] * ry - w[a + 1] * rx - c.uz
    const vn = vx * nx + vy * ny + vz * nz
    const out = Math.min(1.5, (0.15 * Math.max(0, depth - 0.003)) / dt)
    const want = Math.max(out, vn < -0.5 ? -bounce * vn : 0)
    if (vn >= want) return
    const j = (want - vn) / this.give(i, rx, ry, rz, nx, ny, nz)
    this.kick(i, rx, ry, rz, j * nx, j * ny, j * nz)
    const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz
    const t = Math.sqrt(tx * tx + ty * ty + tz * tz)
    if (t < 1e-6) return
    const jt = Math.min(grip * j, t / this.give(i, rx, ry, rz, tx / t, ty / t, tz / t))
    this.kick(i, rx, ry, rz, (-jt * tx) / t, (-jt * ty) / t, (-jt * tz) / t)
  }

  /** World-axes turn rate per unit of angular impulse (x, y, z): the inertia is the same all round its own axis. */
  private spinOf(i: number, x: number, y: number, z: number) {
    const s = this.specs[i], R = this.R
    const ax = R[2], ay = R[5], az = R[8]
    const along = x * ax + y * ay + z * az
    const k = along * (1 / s.inertiaUp - 1 / s.inertia)
    turn[0] = x / s.inertia + k * ax
    turn[1] = y / s.inertia + k * ay
    turn[2] = z / s.inertia + k * az
  }

  /** How much speed a unit of impulse gives the point r along n. */
  private give(i: number, rx: number, ry: number, rz: number, nx: number, ny: number, nz: number): number {
    this.spinOf(i, ry * nz - rz * ny, rz * nx - rx * nz, rx * ny - ry * nx)
    const ux = turn[1] * rz - turn[2] * ry, uy = turn[2] * rx - turn[0] * rz, uz = turn[0] * ry - turn[1] * rx
    return 1 / this.specs[i].mass + ux * nx + uy * ny + uz * nz
  }

  private kick(i: number, rx: number, ry: number, rz: number, jx: number, jy: number, jz: number) {
    const a = i * 3, m = this.specs[i].mass
    this.vel[a] += jx / m
    this.vel[a + 1] += jy / m
    this.vel[a + 2] += jz / m
    this.spinOf(i, ry * jz - rz * jy, rz * jx - rx * jz, rx * jy - ry * jx)
    this.omega[a] += turn[0]
    this.omega[a + 1] += turn[1]
    this.omega[a + 2] += turn[2]
  }

  private move(i: number, dt: number, car: Vehicle | null, ground: Ground) {
    const s = this.specs[i], o = i * PLACE, a = i * 3, p = this.place, v = this.vel, w = this.omega, R = this.R
    this.matrix(i)
    v[a + 2] -= G * dt
    const cx = p[o] + R[2] * s.middle, cy = p[o + 1] + R[5] * s.middle, cz = p[o + 2] + R[8] * s.middle
    // The way the ground faces there, over its foot's size.
    const z0 = ground.height(cx, cy)
    let gx = (z0 - ground.height(cx + 0.2, cy)) / 0.2, gy = (z0 - ground.height(cx, cy + 0.2)) / 0.2
    const gl = Math.sqrt(gx * gx + gy * gy + 1)
    gx /= gl; gy /= gl
    const gz = 1 / gl
    const pts = s.points
    for (let k = 0; k < pts.length; k += 3) {
      const rx = R[0] * pts[k] + R[1] * pts[k + 1] + R[2] * (pts[k + 2] - s.middle)
      const ry = R[3] * pts[k] + R[4] * pts[k + 1] + R[5] * (pts[k + 2] - s.middle)
      const rz = R[6] * pts[k] + R[7] * pts[k + 1] + R[8] * (pts[k + 2] - s.middle)
      deep[k / 3] = cz + rz > z0 + 1.5 ? -1 : ground.height(cx + rx, cy + ry) - (cz + rz)
    }
    for (let round = 0; round < ROUNDS; round++) {
      for (let k = 0; k < pts.length; k += 3) {
        const depth = deep[k / 3]
        if (depth <= 0) continue
        c.rx = R[0] * pts[k] + R[1] * pts[k + 1] + R[2] * (pts[k + 2] - s.middle)
        c.ry = R[3] * pts[k] + R[4] * pts[k + 1] + R[5] * (pts[k + 2] - s.middle)
        c.rz = R[6] * pts[k] + R[7] * pts[k + 1] + R[8] * (pts[k + 2] - s.middle)
        c.nx = gx; c.ny = gy; c.nz = gz
        c.ux = c.uy = c.uz = 0
        this.push(i, depth, GRIP, BOUNCE, dt)
      }
      if (!car) continue
      const Q = car.R, b = car.omega
      const ox = Q[0] * b[0] + Q[1] * b[1] + Q[2] * b[2], oy = Q[3] * b[0] + Q[4] * b[1] + Q[5] * b[2], oz = Q[6] * b[0] + Q[7] * b[1] + Q[8] * b[2]
      for (let k = 0; k < s.balls.length; k += 2) {
        const u = s.balls[k] - s.middle, r = s.balls[k + 1]
        const x = cx + R[2] * u, y = cy + R[5] * u, z = cz + R[8] * u
        for (let e = 0; e < BOXES.length; e++) {
          const depth = this.intoCar(e, car, x, y, z, r)
          if (depth <= 0) continue
          c.rx = R[2] * u - r * c.nx; c.ry = R[5] * u - r * c.ny; c.rz = R[8] * u - r * c.nz
          const qx = x - car.pos[0], qy = y - car.pos[1], qz = z - car.pos[2]
          c.ux = car.vel[0] + oy * qz - oz * qy
          c.uy = car.vel[1] + oz * qx - ox * qz
          c.uz = car.vel[2] + ox * qy - oy * qx
          this.push(i, depth, CAR_GRIP, CAR_BOUNCE, dt)
        }
      }
    }
    // A little drag, then on it goes.
    const keep = 1 - 0.25 * dt, spin = 1 - 0.8 * dt
    for (let k = 0; k < 3; k++) { v[a + k] *= keep; w[a + k] *= spin }
    const mx = cx + v[a] * dt, my = cy + v[a + 1] * dt, mz = cz + v[a + 2] * dt
    const qw = p[o + 3], qx = p[o + 4], qy = p[o + 5], qz = p[o + 6]
    const hx = w[a] * dt / 2, hy = w[a + 1] * dt / 2, hz = w[a + 2] * dt / 2
    let nw = qw - hx * qx - hy * qy - hz * qz, nx = qx + hx * qw + hy * qz - hz * qy, ny = qy + hy * qw + hz * qx - hx * qz, nz = qz + hz * qw + hx * qy - hy * qx
    const l = Math.sqrt(nw * nw + nx * nx + ny * ny + nz * nz)
    nw /= l; nx /= l; ny /= l; nz /= l
    p[o + 3] = nw; p[o + 4] = nx; p[o + 5] = ny; p[o + 6] = nz
    this.matrix(i)
    p[o] = mx - R[2] * s.middle
    p[o + 1] = my - R[5] * s.middle
    p[o + 2] = mz - R[8] * s.middle
    const slow = v[a] ** 2 + v[a + 1] ** 2 + v[a + 2] ** 2 < 0.0036 && w[a] ** 2 + w[a + 1] ** 2 + w[a + 2] ** 2 < 0.06
    this.still[i] = slow ? this.still[i] + dt : 0
    if (this.still[i] > REST) this.sleep(i)
  }
}

/** Shared results: `spinOf`'s turn rate, and how deep each of a thing's points is in the ground. */
const turn = new Float64Array(3)
const deep = new Float64Array(16)
