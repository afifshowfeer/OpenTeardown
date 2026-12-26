/**
 * What the car's physics asks of the world: the contract between `terrain.ts` (the island, read from the world
 * export) and `../sim/vehicle.ts`. Kept apart so the vehicle can be built and tested on flat ground.
 *
 * World axes are the export's build axes: X east, Y north, Z up, metres, sea level at Z = 0
 * (docs/TEST_DRIVE.md 3.4; world/export/world.json "axes"). Drawing converts to glTF as (x, y, z) -> (x, z, -y).
 */

/** A ground surface's grip, from world/export/surface.json (`peak` and `slide` are friction coefficients). */
export interface SurfaceGrip {
  id: number
  name: string
  /** Peak friction coefficient (the top of the tyre curve). */
  peak: number
  /** Friction coefficient when fully sliding. */
  slide: number
  /** Rolling resistance coefficient. */
  rolling: number
}

/** A shape the body cannot pass through (TEST_DRIVE 4.7). Heights are absolute Z. */
export type Solid =
  /** `low`: shorter than the bumper's middle, and the bumper's lower edge meets it all the same (a tall stump). */
  | { shape: 'cylinder'; x: number; y: number; radius: number; z0: number; z1: number; low?: boolean }
  /** A box turned by `yaw` (radians about +Z, from +X towards +Y); `size` is [along X, along Y, up Z] before turning. */
  | { shape: 'box'; centre: [number, number, number]; size: [number, number, number]; yaw: number }
  /** A boulder: half sizes along its own X, Y and up, turned by `yaw`. The car's side meets its slope, not a box round it. */
  | { shape: 'ellipsoid'; centre: [number, number, number]; radii: [number, number, number]; yaw: number }
  /** A thin wall, barrier or railing along a polyline of [x, y, z_base] points. */
  | { shape: 'wall'; points: [number, number, number][]; height: number; thickness: number }
  /**
   * A piece of a drawn object worked out by the world build (world/wb/collision.py, task 10 phase 2): an upright prism over a
   * convex footprint, from `z0` up to its top `z1`. Make one with `hull()`: `points` anticlockwise seen from above; `x`, `y`
   * its middle and `r` the circle round it from there; `planes` (nx, ny, d) per side i, from points[i] to points[i + 1], the
   * outward normal and its distance, so a point is inside when nx·x + ny·y < d for every side.
   */
  | HullSolid

export interface HullSolid {
  shape: 'hull'
  points: [number, number][]
  z0: number
  z1: number
  x: number
  y: number
  r: number
  planes: Float64Array
}

/** A hull solid from its footprint's corners (either way round; made anticlockwise) and its bottom and top. */
export function hull(points: readonly (readonly number[])[], z0: number, z1: number): HullSolid {
  const pts = points.map((p) => [p[0], p[1]] as [number, number])
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    area += a[0] * b[1] - b[0] * a[1]
  }
  if (area < 0) pts.reverse()
  let x = 0, y = 0
  for (const p of pts) { x += p[0]; y += p[1] }
  x /= pts.length
  y /= pts.length
  let r = 0
  const planes = new Float64Array(3 * pts.length)
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    r = Math.max(r, Math.sqrt((a[0] - x) ** 2 + (a[1] - y) ** 2))
    const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.sqrt(ex * ex + ey * ey) || 1
    const nx = ey / l, ny = -ex / l
    planes[3 * i] = nx; planes[3 * i + 1] = ny; planes[3 * i + 2] = nx * a[0] + ny * a[1]
  }
  return { shape: 'hull', points: pts, z0, z1, x, y, r, planes }
}

/** Something light the car can knock over (`movable` below makes one from its sizes; src/sim/movables.ts moves it). Its own axes: Z up from the middle of its foot. */
export interface MovableSpec {
  /** Where it stands, the middle of its foot. */
  x: number
  y: number
  z: number
  height: number
  /** From the middle of the foot to its edge, m. */
  foot: number
  mass: number
  /** Height of its centre of mass, and its moments of inertia about it: tipping over, and spinning about its own axis. */
  middle: number
  inertia: number
  inertiaUp: number
  /** Points that rest on the ground: x, y, z each. */
  points: number[]
  /** Balls up its axis that the car pushes: height, radius each. */
  balls: number[]
}

export interface Ground {
  /** What the car can knock over, if anything. */
  readonly movables?: MovableSpec[]
  /**
   * Height of whatever the tyre stands on at (x, y): the road surface with its camber, the zone features
   * (potholes, rocks, bumps, washboard...), or the land. Continuous wherever the drawn world is continuous.
   */
  height(x: number, y: number): number
  /** The surface at (x, y). */
  surface(x: number, y: number): SurfaceGrip
  /** True where (x, y) is open sea, which the car may not enter (TEST_DRIVE 4.7). */
  inSea(x: number, y: number): boolean
  /** Solids whose footprint comes within `radius` m of (x, y). */
  solidsNear(x: number, y: number, radius: number): Solid[]
}

export const ASPHALT: SurfaceGrip = { id: 1, name: 'asphalt', peak: 1.0, slide: 0.75, rolling: 0.012 }

/** Flat, endless ground at height `z`: for tests and the bench. */
export function flatGround(z = 0, grip: SurfaceGrip = ASPHALT, solids: Solid[] = []): Ground {
  return {
    height: () => z,
    surface: () => grip,
    inSea: () => false,
    solidsNear: () => solids,
  }
}

/** A movable's body from its sizes: a foot `foot` m from middle to edge (corners of a square when `square`), `top` m wide at `height`. */
export function movable(x: number, y: number, z: number, o: { height: number; foot: number; square: boolean; low: number; top: number; mass: number }): MovableSpec {
  const points: number[] = []
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2, r = o.square ? o.foot * Math.SQRT2 : o.foot
    points.push(r * Math.cos(a), r * Math.sin(a), 0)
  }
  for (let k = 0; k < 4; k++) points.push(o.top * Math.cos((k * Math.PI) / 2), o.top * Math.sin((k * Math.PI) / 2), o.height)
  const balls: number[] = []
  for (let k = 0; k < 5; k++) {
    const t = (k + 0.5) / 5
    balls.push(t * o.height, Math.max(0.04, o.low + (o.top - o.low) * t))
  }
  // Most of the weight is in the foot.
  return { x, y, z, height: o.height, foot: o.foot, mass: o.mass, middle: 0.27 * o.height, inertia: 0.085 * o.mass * o.height ** 2, inertiaUp: 0.35 * o.mass * o.foot ** 2, points, balls }
}
