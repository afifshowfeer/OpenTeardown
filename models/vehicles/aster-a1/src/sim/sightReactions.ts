/**
 * What reacts at the sights (task 10 phase 3, step 3; *provisional*):
 *   - the rocking stone rocks a little when the car hits it, dying away in a few seconds (it stays solid: drawn only);
 *   - sheep walk away from a car that comes slowly (under 15 km/h, within 9 m, coming nearer), up to 3.5 m from where they
 *     stood, and stand their ground before a fast one; they come back once the car has gone. A sheep is solid where it is:
 *     its own cylinder (the build keeps the animals' hand-written solids) moves with it.
 * Pure numbers, in the island's axes (x east, y north). The drive loop steps it (testDriveStore), the sights read it
 * (worldSights.ts). Nothing allocates once made.
 */
import type { Solid } from '@openteardown/drive/world/ground.ts'

export interface ReactingThing { index: number; sight: string; g: string; x: number; y: number }

const SLOW = 15 / 3.6 // m/s: a car coming slower than this is one sheep move away from
const SEES = 9 // m
const FAR = 3.5 // m: no further than this from where it stood
const WALK = 1.3 // m/s
const HOME = 0.35 // m/s, back when the car has gone
const GONE = 20 // m
const ROCK_PERIOD = 1.7 // s
const ROCK_DIES = 1.4 // s for the swing to fall to a third
const ROCK_MOST = 0.05 // rad, about 3 degrees

interface Sheep { thing: number; hx: number; hy: number; hz: number; dx: number; dy: number; dz: number; yaw: number; solid: (Solid & { shape: 'cylinder' }) | null }
interface Rock { thing: number; x: number; y: number; reach: number; t: number; amp: number; ax: number; ay: number }

export class SightReactions {
  readonly sheep: Sheep[] = []
  readonly rocks: Rock[] = []
  /** Per thing index: its sheep or rock, else -1 (for the sights' drawing). */
  private readonly sheepOf = new Map<number, number>()
  private readonly rockOf = new Map<number, number>()

  private readonly height: ((x: number, y: number) => number) | null

  constructor(things: ReactingThing[], solidsNear: ((x: number, y: number, r: number) => Solid[]) | null, rockReach = 5,
    height: ((x: number, y: number) => number) | null = null) {
    this.height = height
    for (const t of things) {
      if (t.g.startsWith('sheep')) {
        // The sheep's own cylinder: the nearest small one at its place.
        let solid: Sheep['solid'] = null
        for (const s of solidsNear?.(t.x, t.y, 1) ?? []) {
          if (s.shape === 'cylinder' && s.radius < 1.1 && (!solid || Math.hypot(s.x - t.x, s.y - t.y) < Math.hypot(solid.x - t.x, solid.y - t.y))) solid = s
        }
        this.sheepOf.set(t.index, this.sheep.length)
        const hx = solid?.x ?? t.x, hy = solid?.y ?? t.y
        this.sheep.push({ thing: t.index, hx, hy, hz: height?.(hx, hy) ?? 0, dx: 0, dy: 0, dz: 0, yaw: 0, solid })
      } else if (t.sight === 'rocking_stone') {
        this.rockOf.set(t.index, this.rocks.length)
        this.rocks.push({ thing: t.index, x: t.x, y: t.y, reach: rockReach, t: 0, amp: 0, ax: 1, ay: 0 })
      }
    }
  }

  /** One frame: the car at (x, y) moving at (vx, vy) m/s; `hit` when it met a solid this frame. */
  step(x: number, y: number, vx: number, vy: number, hit: boolean, dt: number) {
    const speed = Math.hypot(vx, vy)
    for (const s of this.sheep) {
      const sx = s.hx + s.dx, sy = s.hy + s.dy
      const ox = sx - x, oy = sy - y, d = Math.hypot(ox, oy)
      const coming = (vx * ox + vy * oy) > 0.2 * speed * d
      let wx = 0, wy = 0, v = 0
      if (d < SEES && speed < SLOW && coming && d > 1e-3) {
        wx = ox / d; wy = oy / d; v = WALK
      } else if (d > GONE && (s.dx || s.dy)) {
        const h = Math.hypot(s.dx, s.dy)
        if (h < HOME * dt) {
          s.dx = s.dy = s.dz = 0
          if (s.solid) { s.solid.x = s.hx; s.solid.y = s.hy }
        } else { wx = -s.dx / h; wy = -s.dy / h; v = HOME }
      }
      if (v) {
        let nx = s.dx + wx * v * dt, ny = s.dy + wy * v * dt
        const h = Math.hypot(nx, ny)
        if (h > FAR) { nx *= FAR / h; ny *= FAR / h }
        if (nx !== s.dx || ny !== s.dy) s.yaw = Math.atan2(ny - s.dy, nx - s.dx)
        s.dx = nx; s.dy = ny
        // Up or down the slope with the ground under it.
        if (this.height) s.dz = this.height(s.hx + nx, s.hy + ny) - s.hz
        if (s.solid) { s.solid.x = s.hx + s.dx; s.solid.y = s.hy + s.dy }
      }
    }
    for (const r of this.rocks) {
      if (r.amp) r.t += dt
      if (hit && Math.hypot(x - r.x, y - r.y) < r.reach + 3 && speed > 0.5) {
        // Swings about the level line across the way the car came.
        const amp = Math.min(ROCK_MOST, speed * 0.006)
        if (amp > r.amp * Math.exp(-r.t / ROCK_DIES)) { r.amp = amp; r.t = 0; r.ax = -vy / speed; r.ay = vx / speed }
      }
      if (r.amp && r.t > 6 * ROCK_DIES) { r.amp = 0; r.t = 0 }
    }
  }

  /** A sheep's step from where it stood: [dx, dy, yaw] (yaw 0 while it has not moved), or null for a thing that is not one. */
  sheepAt(thing: number): Sheep | null {
    const k = this.sheepOf.get(thing)
    return k === undefined ? null : this.sheep[k]
  }

  /** The rocking stone's tilt now: angle (rad) about the level axis (ax, ay), or null. */
  rockAt(thing: number): { angle: number; ax: number; ay: number } | null {
    const k = this.rockOf.get(thing)
    if (k === undefined) return null
    const r = this.rocks[k]
    const angle = r.amp ? r.amp * Math.exp(-r.t / ROCK_DIES) * Math.sin((2 * Math.PI * r.t) / ROCK_PERIOD) : 0
    return { angle, ax: r.ax, ay: r.ay }
  }

  /** Back where they stood (Reset, a new drive). */
  reset() {
    for (const s of this.sheep) {
      s.dx = s.dy = s.dz = 0; s.yaw = 0
      if (s.solid) { s.solid.x = s.hx; s.solid.y = s.hy }
    }
    for (const r of this.rocks) { r.amp = 0; r.t = 0 }
  }
}

/** The one the drive and the sights share, made once the sights' list has come. */
export let sightReactions: SightReactions | null = null
export function setSightReactions(r: SightReactions | null) { sightReactions = r }
