/**
 * The car as a body on four corners, meeting the world (TEST_DRIVE 4.1-4.3 and 4.7). No 3D code: it runs under node.
 *
 * - The body (sprung mass) moves in all six directions. Its frame is the model's glTF frame (X to the car's left,
 *   Y up, Z forward), its origin at the centre of mass; the world is the export's build axes (X east, Y north, Z up).
 * - Each corner (unsprung mass) moves only along the body's up axis, by its suspension travel (0 at the static ride
 *   height, positive in bump), along the path the real geometry gives (`cornerPose`, read once into tables).
 * - Each tyre is a circle in its wheel plane, with the ground sampled at 7 angles × 3 points across the tread. All
 *   the ground inside the circle shares the load (contactPatch.ts): the tyre wraps round a rock, and a pothole's
 *   far wall pushes the wheel back as well as up.
 * - Spring (with the geometry's motion ratio), damper (`damperForce` through the damper's own ratio), bump and
 *   rebound stops, anti-roll bar and twist beam (rates from `loads`) act between corner and body.
 * - Solids (walls, trees, boxes) push the body back with a stiff, heavily damped spring: it stops without bouncing.
 *   Six underbody points slide on the ground with high friction when they touch. The sea is a hard edge, and a car
 *   tipped past 60° for a second is set back on its wheels.
 *
 * Tyre forces are the caller's (testDrive.ts): it sets `fx`, `fy` per corner after `contact()` and before
 * `integrate()`, and owns the front wheel speeds through the driveline. Hot paths do not allocate.
 */

import { CORNERS, cornerPose, damperForce, loads, barAngle, RATES, type CornerId, type CornerPose, type StrutCorner, type SuspRigData } from './suspension.ts'
import { geometryFrom, type SteeringGeometry } from './steering.ts'
import { ACROSS, ANGLES, COS, LINES, press, Pressed, SIN } from './contactPatch.ts'
import { patchyGrip } from './looseGround.ts'
import { isLoose, TYRE } from './tyre.ts'
import type { Ground, Solid, SurfaceGrip } from '../world/ground.ts'
import { ASPHALT } from '../world/ground.ts'
import { length2, length3 } from '../world/lengths.ts'

const G = 9.81

/** Illustrative figures for this fictional car (TEST_DRIVE 4.1). */
export const VEHICLE = {
  mass: 1150,
  /** Wheel, tyre, hub, brake, knuckle and part of the arm, per corner, kg. */
  unsprung: { front: 38, rear: 32 },
  /** Whole car's centre of mass above the ground at rest, m, and share of its weight on the front axle. */
  cgHeight: 0.55,
  frontShare: 0.62,
  /** Body moments of inertia, kg·m²: roll (about the car's Z), pitch (X), yaw (Y). */
  inertia: { roll: 380, pitch: 1500, yaw: 1650 },
  /** Bump and rebound stops: stiffness 0 at contact, 40 kN/m after 5 mm, 400 kN/m after 15 mm. */
  stop: { k1: 40_000, d1: 0.005, k2: 400_000, d2: 0.015 },
  /** Solids: a soft spring with a lot of damping (TEST_DRIVE 4.7), N/m and N·s/m per touching point. */
  solid: { stiffness: 400_000, damping: 150_000, friction: 0.4 },
  /** Underbody points on the ground: N/m, N·s/m, the sliding friction, and the most a point carries before the floor gives, N. */
  underbody: { stiffness: 300_000, damping: 15_000, friction: 0.6, most: 40_000 },
  /** The rest of the body's outline on the ground (BODY): bumpers, floor, tank, exhaust; stiffer and better damped, so a bumper
   *  meeting rock at walking pace gives a few centimetres, not a bounce (world revamp 8B; illustrative). The floor gives at
   *  `mostUp` a point, as the underbody's does, so a tall stump under it cannot throw the car; a face takes up to `most`.
   *  Coming away it pushes with `rebound` of that: it crumples rather than bounces. */
  body: { stiffness: 2_500_000, damping: 60_000, friction: 0.4, most: 100_000, mostUp: 40_000, rebound: 0.3 },
  /** The most the ground under the floor (normal within 45° of up) pushes on all the body's points together, N: seven times the car's weight. */
  floorMost: 80_000,
  /** The same for the faces together (bumpers against a step, the body against a bank), N: about 18 g, a hard knock. */
  faceMost: 200_000,
  /** Tipped past this (radians) for `rightAfter` seconds, the car is set back on its wheels over `rightTime`. */
  rightAngle: (60 * Math.PI) / 180,
  rightAfter: 1,
  rightTime: 1,
  /** Air drag: ½·ρ·CdA·v², the same 0.66 m² (Cd 0.36 × 1.83 m²) as the Drive view's road load, kg/m³ and m². */
  air: { density: 1.2, cda: 0.66 },
}

export interface UnderbodyPoint {
  name: string
  /** Car frame (glTF axes, metres, model origin on the ground between the axles). */
  point: [number, number, number]
  /** Half sizes of the patch of body the point stands for, across (x) and along (z) the car: looked over near the ground. */
  patch?: [number, number]
}

/**
 * Underbody contact points (TEST_DRIVE 4.7). model.glb has no empties for them yet (TEST_DRIVE 8.3), so they are
 * taken from the bounding boxes of its nodes: the sump and gearbox points at the underside of `Body_Undertray`
 * (y 0.165) beneath the centres of `Eng_OilPan` and `Trans_GearCase`, the twist beam's points at the underside of
 * `Susp_RearCrossBeam` (y 0.256) 0.55 m either side, the sills' at the underside of `Body_Sills` (y 0.215) at the
 * middle of their length, 0.70 m out. tests/vehicleSim.test.ts checks them against model.glb.
 */
export const UNDERBODY: UnderbodyPoint[] = [
  { name: 'sump', point: [0.002, 0.165, 1.36] },
  { name: 'gearbox', point: [0.362, 0.165, 1.251] },
  { name: 'rear beam left', point: [0.55, 0.256, -1.1] },
  { name: 'rear beam right', point: [-0.55, 0.256, -1.1] },
  { name: 'left sill', point: [0.7, 0.215, -0.005] },
  { name: 'right sill', point: [-0.7, 0.215, -0.005] },
]

/**
 * The body's lower outline in the car frame (x left, y up, z forward, metres from the model's origin on the ground
 * between the axles): the lowest point of everything fixed to the body (not wheels, brakes or arms) in 10 cm slices
 * along the car, in the middle (|x| under 0.45), between (0.45 to 0.7) and outside (past 0.7); 9 where a slice has
 * nothing there (over a wheel, the arch is left out). Read from model.glb's meshes, Draco decoded
 * (tests/bodyContact.test.ts drives against it). [z, middle, between, outside]
 */
export const BODY_OUTLINE: readonly (readonly [number, number, number, number])[] = [
  [-2.0, 0.268, 0.275, 0.326], [-1.9, 0.213, 0.214, 0.297], [-1.8, 0.222, 0.222, 0.242], [-1.7, 0.234, 0.229, 0.229],
  [-1.6, 0.233, 0.345, 0.227], [-1.5, 0.237, 0.345, 9], [-1.4, 0.245, 0.345, 9], [-1.2, 0.197, 0.345, 9],
  [-1.0, 0.13, 0.124, 0.217], [-0.9, 0.142, 0.124, 0.207], [-0.8, 0.142, 0.218, 0.212], [-0.7, 0.13, 0.124, 0.212],
  [-0.6, 0.142, 0.222, 0.212], [-0.5, 0.204, 0.236, 0.212], [-0.4, 0.167, 0.236, 0.212], [-0.3, 0.205, 0.236, 0.212],
  [-0.2, 0.142, 0.236, 0.212], [-0.1, 0.205, 0.236, 0.213], [0.0, 0.205, 0.236, 0.213], [0.1, 0.204, 0.236, 0.213],
  [0.2, 0.205, 0.159, 0.213], [0.3, 0.159, 0.236, 0.213], [0.4, 0.205, 0.236, 0.212], [0.5, 0.205, 0.236, 0.212],
  [0.6, 0.204, 0.236, 0.212], [0.7, 0.159, 0.159, 0.212], [0.8, 0.166, 0.222, 0.212], [0.9, 0.195, 0.21, 0.213],
  [1.0, 0.165, 0.165, 9], [1.1, 0.255, 0.341, 9], [1.2, 0.282, 0.341, 9], [1.3, 0.287, 0.165, 9], [1.4, 0.265, 0.368, 9],
  [1.5, 0.255, 0.56, 9], [1.6, 0.165, 0.165, 0.21], [1.7, 0.204, 0.204, 0.21], [1.8, 0.206, 0.206, 0.258],
  [1.9, 0.214, 0.217, 0.277], [2.0, 0.24, 0.24, 0.295], [2.05, 0.3, 0.32, 9], [2.08, 0.4, 9, 9],
]

/** Rows of body points along the car, m (about 0.35 m apart), and the points across each row: x and outline band. */
const BODY_ROWS = [-1.98, -1.75, -1.45, -1.2, -0.95, -0.65, -0.35, -0.05, 0.25, 0.55, 0.85, 1.15, 1.45, 1.7, 1.92]
const BODY_ACROSS: [number, number][] = [[0, 1], [0.3, 1], [-0.3, 1], [0.58, 2], [-0.58, 2], [0.8, 3], [-0.8, 3]]

function bodyName(z: number, band: number) {
  if (z > 1.75) return 'front bumper'
  if (z > 0.95) return 'front underside'
  if (z < -1.8) return 'rear bumper'
  if (z < -1.1) return band === 1 ? 'exhaust' : 'rear bumper'
  if (z < -0.6 && band < 3) return 'fuel tank'
  return band === 3 ? 'sill' : 'floor'
}

/**
 * The rest of the body checked against the ground as the underbody points are (world revamp 8B): a point for each row
 * and band of BODY_OUTLINE, at the lowest the outline goes within half a row of it, so a rock between two rows meets
 * the lower of them; and the bumpers' faces, which meet a ledge. Each point stands for the patch round it (`patch`, half
 * the way to the next point across and along), which it looks over when the ground comes near. Car frame, as UNDERBODY.
 */
export const BODY: UnderbodyPoint[] = (() => {
  const out: UnderbodyPoint[] = []
  for (const z of BODY_ROWS) {
    for (const [x, band] of BODY_ACROSS) {
      let y = 9
      for (const row of BODY_OUTLINE) if (Math.abs(row[0] - z) <= 0.18) y = Math.min(y, row[band])
      if (y >= 9 || y > 0.5) continue
      out.push({ name: bodyName(z, band), point: [x, y, z], patch: [band === 3 ? 0.05 : 0.075, 0.085] })
    }
  }
  // The bumpers' faces.
  for (const [x, y, z] of [[0, 0.42, 2.08], [0, 0.3, 2.05], [0.4, 0.3, 2.03], [-0.4, 0.3, 2.03], [0.72, 0.33, 1.96], [-0.72, 0.33, 1.96]]) {
    out.push({ name: 'front bumper', point: [x, y, z], patch: [0.1, 0.02] })
  }
  for (const [x, y, z] of [[0, 0.42, -2.03], [0, 0.3, -2.02], [0.45, 0.32, -2.0], [-0.45, 0.32, -2.0], [0.76, 0.35, -1.9], [-0.76, 0.35, -1.9]]) {
    out.push({ name: 'rear bumper', point: [x, y, z], patch: [0.1, 0.02] })
  }
  return out
})()

/** Points round the body's outline, car frame, checked against solids: bumper corners, bumper middles, doors. */
export const HULL: [number, number, number][] = [
  [0.8, 0.5, 2.0], [-0.8, 0.5, 2.0], [0, 0.5, 2.05],
  [0.8, 0.5, -1.98], [-0.8, 0.5, -1.98], [0, 0.5, -2.02],
  [0.86, 0.55, 0.9], [-0.86, 0.55, 0.9], [0.86, 0.55, -0.9], [-0.86, 0.55, -0.9],
]

export interface Gearbox {
  gearRatios: number[]
  finalDrive: number
  reverseRatio: number
}

/** Everything the vehicle takes from the model: suspension rig, steering geometry, gearbox, underbody points. */
export interface VehicleGeometry {
  susp: SuspRigData
  steering: SteeringGeometry
  gearbox: Gearbox | null
  underbody: UnderbodyPoint[]
}

/**
 * Reads the vehicle's geometry from the model's node extras, by node name: `extrasOf` is
 * `(n) => root.getObjectByName(n)?.userData` in a rig, or a lookup in model.glb's node list in a test.
 * Underbody points come from empties named `Underbody_<Name>` when the model has them, else from `UNDERBODY`.
 */
export function vehicleGeometry(extrasOf: (name: string) => Record<string, unknown> | undefined): VehicleGeometry {
  const susp = extrasOf('Suspension_Assembly')?.suspRig
  const steer = extrasOf('Steering_Assembly')
  if (typeof susp !== 'string' || !steer) throw new Error('The model has no suspension or steering rig data')
  const trans = extrasOf('Trans_Assembly')
  const underbody = UNDERBODY.map((u) => {
    const point = extrasOf(`Underbody_${u.name.replace(/ (.)/g, (_, c: string) => c.toUpperCase()).replace(/^./, (c) => c.toUpperCase())}`)?.point
    return Array.isArray(point) ? { name: u.name, point: point as [number, number, number] } : u
  })
  return {
    susp: JSON.parse(susp) as SuspRigData,
    steering: geometryFrom(steer),
    gearbox: trans && Array.isArray(trans.gearRatios)
      ? { gearRatios: trans.gearRatios as number[], finalDrive: trans.finalDrive as number, reverseRatio: trans.reverseRatio as number }
      : null,
    underbody,
  }
}

/** Corner tables, 1 mm apart over the travel and a margin past the stops. */
const TABLE_MIN = -0.11
const TABLE_STEP = 0.001
const TABLE_N = 221

interface CornerTable {
  /** Spring force at the wheel above its static preload, N (positive pushes the wheel down). */
  spring: Float64Array
  /** Damper closing speed per unit of wheel travel speed. */
  damperRatio: Float64Array
  /** Wheel centre's sideways and fore-aft shift from rest, car frame, m. */
  dx: Float64Array
  dz: Float64Array
}

function lookup(table: Float64Array, s: number) {
  let f = (s - TABLE_MIN) / TABLE_STEP
  if (f < 0) f = 0
  else if (f > TABLE_N - 1.000001) f = TABLE_N - 1.000001
  const i = Math.floor(f)
  const t = f - i
  return table[i] + (table[i + 1] - table[i]) * t
}

/** Force of a rubber stop pressed by p metres (zero at contact, stiffening fast). */
export function stopForce(p: number) {
  if (p <= 0) return 0
  const { k1, d1, k2, d2 } = VEHICLE.stop
  if (p < d1) return (k1 / d1) * p * p * 0.5
  const f1 = k1 * d1 * 0.5
  if (p < d2) {
    const q = p - d1
    return f1 + k1 * q + ((k2 - k1) / (d2 - d1)) * q * q * 0.5
  }
  const f2 = f1 + k1 * (d2 - d1) + (k2 - k1) * (d2 - d1) * 0.5
  return f2 + k2 * (p - d2)
}

export interface VehicleOptions {
  /** Scales the dampers (1 = the real ones; 0 for measuring the undamped ride frequency). */
  damping?: number
}

/** A body-to-world rotation from heading (radians from +X towards +Y, the way the car faces), pitch (nose up) and roll (left side up). */
export function poseQuaternion(out: Float64Array, heading: number, pitch = 0, roll = 0) {
  // Base: car Z (forward) to (cos h, sin h, 0), car Y (up) to world Z, car X (left) to (−sin h, cos h, 0).
  const c = Math.cos(heading)
  const s = Math.sin(heading)
  matToQuat(out, -s, 0, c, c, 0, s, 0, 1, 0)
  // Then pitch about the car's X (nose up is −angle), then roll about its Z.
  mulAxisAngle(out, 1, 0, 0, -pitch)
  mulAxisAngle(out, 0, 0, 1, roll)
  return out
}

/** q from a rotation matrix given by rows. */
function matToQuat(q: Float64Array, m00: number, m01: number, m02: number, m10: number, m11: number, m12: number, m20: number, m21: number, m22: number) {
  const tr = m00 + m11 + m22
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    q[0] = 0.25 * s
    q[1] = (m21 - m12) / s
    q[2] = (m02 - m20) / s
    q[3] = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    q[0] = (m21 - m12) / s
    q[1] = 0.25 * s
    q[2] = (m01 + m10) / s
    q[3] = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    q[0] = (m02 - m20) / s
    q[1] = (m01 + m10) / s
    q[2] = 0.25 * s
    q[3] = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2
    q[0] = (m10 - m01) / s
    q[1] = (m02 + m20) / s
    q[2] = (m12 + m21) / s
    q[3] = 0.25 * s
  }
}

/** q = q ⊗ rotation(axis, angle), the axis in the body frame. */
function mulAxisAngle(q: Float64Array, ax: number, ay: number, az: number, angle: number) {
  const s = Math.sin(angle / 2)
  const bw = Math.cos(angle / 2)
  const bx = ax * s
  const by = ay * s
  const bz = az * s
  const w = q[0], x = q[1], y = q[2], z = q[3]
  q[0] = w * bw - x * bx - y * by - z * bz
  q[1] = w * bx + x * bw + y * bz - z * by
  q[2] = w * by - x * bz + y * bw + z * bx
  q[3] = w * bz + x * by - y * bx + z * bw
}

/** Row-major rotation matrix of a unit quaternion (w, x, y, z). */
function quatToMat(m: Float64Array, q: Float64Array) {
  const w = q[0], x = q[1], y = q[2], z = q[3]
  m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - z * w); m[2] = 2 * (x * z + y * w)
  m[3] = 2 * (x * y + z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - x * w)
  m[6] = 2 * (x * z - y * w); m[7] = 2 * (y * z + x * w); m[8] = 1 - 2 * (x * x + y * y)
}

/** The ground under one tyre, in its wheel's plane (contactPatch.ts): filled afresh for each wheel. */
const groundP = new Float64Array(ANGLES * LINES)
const groundQ = new Float64Array(ANGLES * LINES)
/** See `contact`: how much of a sample's height is moved onto its ray, m. */
const LEVEL = 0.03

export type VehicleEventKind = 'bumpStop' | 'reboundStop' | 'underbody' | 'solid' | 'sea' | 'righted'

export class Vehicle {
  readonly geometry: VehicleGeometry
  readonly damping: number
  /** Sprung mass, kg; its centre in the car frame (relative to the model's origin). */
  readonly sprung: number
  readonly cg: Float64Array
  /** Static load on each tyre and the spring preload at each corner, N. */
  readonly staticLoad = new Float64Array(4)
  readonly preload = new Float64Array(4)
  readonly unsprung = new Float64Array(4)
  /** Anti-roll bar and twist beam: wheel force per metre of travel difference, N/m. */
  readonly barRate = { front: 0, rear: 0 }
  private readonly tables: CornerTable[]
  /** Wheel centres at rest, car frame, relative to the centre of mass. */
  private readonly rest = new Float64Array(12)

  // ---- Body state (world: build axes) ----
  /** Centre of mass, m, and its velocity, m/s. */
  readonly pos = new Float64Array(3)
  readonly vel = new Float64Array(3)
  /** Body to world rotation (w, x, y, z), and as a row-major matrix. */
  readonly q = new Float64Array([1, 0, 0, 0])
  readonly R = new Float64Array(9)
  /** Angular velocity in the body frame, rad/s. */
  readonly omega = new Float64Array(3)

  // ---- Corners, in the order FL, FR, RL, RR ----
  readonly travel = new Float64Array(4)
  /** Travel speed, m/s (positive in bump). */
  readonly travelRate = new Float64Array(4)
  private readonly cornerForce = new Float64Array(4)
  private readonly attach = new Float64Array(12)
  /** Road wheel angle about the kingpin, radians, positive pointing left. */
  readonly steer = new Float64Array(4)
  /** Wheel spin, rad/s (positive rolling forwards), and its angle. */
  readonly wheelSpeed = new Float64Array(4)
  readonly spin = new Float64Array(4)
  /** Tyre load (along the contact normal), N; its deflection, m. */
  readonly load = new Float64Array(4)
  readonly deflection = new Float64Array(4)
  /** Tyre forces along and across the wheel in the contact plane, N: set by the caller each step. */
  readonly fx = new Float64Array(4)
  readonly fy = new Float64Array(4)
  /** Contact patch velocity along and across the wheel, m/s. */
  readonly vx = new Float64Array(4)
  readonly vy = new Float64Array(4)
  /** Contact point, normal, and the along / across directions (world), 3 per corner. */
  readonly contactPoint = new Float64Array(12)
  readonly normal = new Float64Array(12)
  readonly along = new Float64Array(12)
  readonly across = new Float64Array(12)
  readonly surface: SurfaceGrip[] = [ASPHALT, ASPHALT, ASPHALT, ASPHALT]
  /** How well the very spot under each tyre grips (looseGround.ts patchyGrip; 1 on a road). */
  readonly grip = new Float64Array([1, 1, 1, 1])
  /** Spring + damper + stop + bar force on each corner, N; and whether a stop is touched (1 bump, −1 rebound). */
  readonly suspForce = new Float64Array(4)
  readonly atStop = new Int8Array(4)
  /**
   * Every point of the body checked against the ground: the six UNDERBODY points (the model's, first, in their order),
   * then BODY. `underbodyLoad` holds the force on each, N.
   */
  readonly points: UnderbodyPoint[]
  readonly underbodyLoad: Float64Array
  /** Step counter, and the step at which each point is next looked at (see `bodyOnGround`). */
  private stepCount = 0
  private readonly nextLook: Int32Array
  private readonly floorTouch: Uint8Array
  /** How each point touched last step: 0 not, 1 ground under the body, 2 a face (`bodyOnGround`). */
  private readonly touchKind: Uint8Array
  /** Force from solids on the body this step, N. */
  solidForce = 0
  /** Seconds tipped past 60°, and the righting in progress (seconds left), if any. */
  private tipped = 0
  private righting = 0
  private readonly rightFrom = new Float64Array(7)
  private readonly rightTo = new Float64Array(7)
  /** Last place on solid ground, kept a few seconds back, for the sea. */
  private readonly safe = new Float64Array(8)
  private readonly safeNext = new Float64Array(8)
  private safeClock = 0
  private solids: Solid[] = []
  private solidsClock = 0
  private seaClock = 0
  /** Counts every `reset`, including the sea's and the righting's: the driveline's wheels must stop too. */
  resets = 0
  /** Events since the caller last cleared them: kind, corner or point index. */
  readonly events: { kind: VehicleEventKind; index: number }[] = []
  private readonly underbodyTouch: Uint8Array

  constructor(geometry: VehicleGeometry, options: VehicleOptions = {}) {
    this.geometry = geometry
    this.damping = options.damping ?? 1
    const { susp } = geometry
    const fl = susp.corners.FL
    const rl = susp.corners.RL
    const L = fl.wheel[2] - rl.wheel[2]
    const zr = rl.wheel[2]
    const M = VEHICLE.mass
    const mf = VEHICLE.unsprung.front
    const mr = VEHICLE.unsprung.rear
    this.sprung = M - 2 * (mf + mr)
    // The whole car's centre of mass is 62 % of the wheelbase forward of the rear axle, 0.55 m up; take the corners out.
    const zCar = zr + VEHICLE.frontShare * L
    const zs = (M * zCar - 2 * mf * fl.wheel[2] - 2 * mr * rl.wheel[2]) / this.sprung
    const ys = (M * VEHICLE.cgHeight - 2 * (mf + mr) * fl.wheel[1]) / this.sprung
    this.cg = new Float64Array([0, ys, zs])
    const sprungFront = (this.sprung * G * (zs - zr)) / L / 2
    const sprungRear = (this.sprung * G) / 2 - sprungFront
    this.tables = CORNERS.map((id, i) => {
      const c = susp.corners[id]
      const front = id[0] === 'F'
      this.unsprung[i] = front ? mf : mr
      this.preload[i] = front ? sprungFront : sprungRear
      this.staticLoad[i] = this.preload[i] + this.unsprung[i] * G
      this.rest[3 * i] = c.wheel[0]
      this.rest[3 * i + 1] = c.wheel[1] - ys
      this.rest[3 * i + 2] = c.wheel[2] - zs
      return cornerTable(c, front ? RATES.spring.front : RATES.spring.rear)
    })
    // Anti-roll bar and twist beam rates at the wheels, from the suspension model's own load sums.
    const d = 0.02
    const poses = {} as Record<CornerId, CornerPose>
    for (const id of CORNERS) poses[id] = cornerPose(susp.corners[id], id === 'FL' || id === 'RL' ? d : 0)
    const arb = (id: 'FL' | 'FR') => barAngle(susp.antiRollBar, susp.corners[id] as StrutCorner, poses[id])
    const l = loads(susp, poses, { arbL: arb('FL'), arbR: arb('FR') })
    this.barRate.front = l.bar.FL / d
    this.barRate.rear = l.bar.RL / d
    this.points = [...geometry.underbody, ...BODY]
    this.underbodyLoad = new Float64Array(this.points.length)
    this.underbodyTouch = new Uint8Array(this.points.length)
    this.nextLook = new Int32Array(this.points.length)
    this.floorTouch = new Uint8Array(this.points.length)
    this.touchKind = new Uint8Array(this.points.length)
    quatToMat(this.R, this.q)
  }

  /** Wheel centre at rest in the car frame (model origin), for corner i. */
  wheelRest(i: number, out: Float64Array | number[]) {
    out[0] = this.rest[3 * i]
    out[1] = this.rest[3 * i + 1] + this.cg[1]
    out[2] = this.rest[3 * i + 2] + this.cg[2]
    return out
  }

  /** Speed along the body's heading, m/s. */
  get forwardSpeed() {
    const R = this.R
    return this.vel[0] * R[2] + this.vel[1] * R[5] + this.vel[2] * R[8]
  }

  /** Angle between the body's up axis and the world's, radians. */
  get tilt() {
    return Math.acos(Math.max(-1, Math.min(1, this.R[7])))
  }

  /** The car-frame origin (on the ground between the axles at rest) in the world. */
  origin(out: Float64Array | number[]) {
    const R = this.R
    const x = -this.cg[0], y = -this.cg[1], z = -this.cg[2] // plain numbers: called every frame, allocates nothing
    out[0] = this.pos[0] + R[0] * x + R[1] * y + R[2] * z
    out[1] = this.pos[1] + R[3] * x + R[4] * y + R[5] * z
    out[2] = this.pos[2] + R[6] * x + R[7] * y + R[8] * z
    return out
  }

  /**
   * Puts the car at rest at (x, y) facing `heading` (radians from +X towards +Y), each wheel on the ground with its
   * static deflection, the body pitched and rolled to the ground under it.
   */
  reset(ground: Ground, x: number, y: number, heading: number) {
    this.resets++
    this.vel.fill(0)
    this.omega.fill(0)
    this.travel.fill(0)
    this.travelRate.fill(0)
    this.wheelSpeed.fill(0)
    this.righting = 0
    this.tipped = 0
    this.nextLook.fill(0)
    this.touchKind.fill(0)
    const c = Math.cos(heading)
    const s = Math.sin(heading)
    // Ground under each wheel, with the car level; then fit pitch and roll and settle the height.
    const z = new Float64Array(4)
    for (let i = 0; i < 4; i++) {
      const lx = this.rest[3 * i]
      const lz = this.rest[3 * i + 2] + this.cg[2]
      const wx = x + c * lz - s * lx
      const wy = y + s * lz + c * lx
      z[i] = ground.height(wx, wy) + TYRE.radius - this.staticLoad[i] / TYRE.stiffness
    }
    const L = this.rest[2] - this.rest[8]
    const track = this.rest[0] - this.rest[3]
    const pitch = Math.atan2((z[0] + z[1]) / 2 - (z[2] + z[3]) / 2, L)
    const roll = Math.atan2((z[0] + z[2]) / 2 - (z[1] + z[3]) / 2, track)
    poseQuaternion(this.q, heading, pitch, roll)
    quatToMat(this.R, this.q)
    const R = this.R
    let px = 0
    let py = 0
    let pz = 0
    for (let i = 0; i < 4; i++) {
      const bx = this.rest[3 * i], by = this.rest[3 * i + 1], bz = this.rest[3 * i + 2]
      const lz = this.rest[3 * i + 2] + this.cg[2]
      px += x + c * lz - s * bx - (R[0] * bx + R[1] * by + R[2] * bz)
      py += y + s * lz + c * bx - (R[3] * bx + R[4] * by + R[5] * bz)
      pz += z[i] - (R[6] * bx + R[7] * by + R[8] * bz)
    }
    this.pos[0] = px / 4
    this.pos[1] = py / 4
    this.pos[2] = pz / 4
    // Where the four wheels are not on one plane, lift the body until none sits deeper than its static deflection.
    let lift = 0
    for (let i = 0; i < 4; i++) {
      const bx = this.rest[3 * i], by = this.rest[3 * i + 1], bz = this.rest[3 * i + 2]
      lift = Math.max(lift, z[i] - (this.pos[2] + R[6] * bx + R[7] * by + R[8] * bz))
    }
    this.pos[2] += lift
    // And until no point of the body is in the ground (a rock or a bank under the body, a step under the bumper).
    let into = 0
    for (const p of this.points) {
      const bx = p.point[0] - this.cg[0], by = p.point[1] - this.cg[1], bz = p.point[2] - this.cg[2]
      const gz = ground.height(this.pos[0] + R[0] * bx + R[1] * by + R[2] * bz, this.pos[1] + R[3] * bx + R[4] * by + R[5] * bz)
      into = Math.max(into, gz - (this.pos[2] + R[6] * bx + R[7] * by + R[8] * bz))
    }
    this.pos[2] += into
    this.saveSafe(this.safe)
    this.saveSafe(this.safeNext)
    this.solidsClock = 0
  }

  private saveSafe(out: Float64Array) {
    out[0] = this.pos[0]
    out[1] = this.pos[1]
    out[2] = this.pos[2]
    out[3] = this.q[0]
    out[4] = this.q[1]
    out[5] = this.q[2]
    out[6] = this.q[3]
  }

  /** Heading of the body, radians from +X towards +Y. */
  get heading() {
    return Math.atan2(this.R[5], this.R[2])
  }

  /**
   * Finds where each tyre touches the ground: deflection, load, the contact frame and the patch's velocity in it.
   * Call once per body step, before the tyre forces.
   */
  contact(ground: Ground) {
    const R = this.R
    const r = TYRE.radius
    // Body up, and the angular velocity in the world.
    const ux = R[1], uy = R[4], uz = R[7]
    const o0 = this.omega[0], o1 = this.omega[1], o2 = this.omega[2]
    const wx = R[0] * o0 + R[1] * o1 + R[2] * o2
    const wy = R[3] * o0 + R[4] * o1 + R[5] * o2
    const wz = R[6] * o0 + R[7] * o1 + R[8] * o2
    for (let i = 0; i < 4; i++) {
      const t = this.tables[i]
      const s = this.travel[i]
      // Wheel centre, body frame from the centre of mass, then world.
      const bx = this.rest[3 * i] + lookup(t.dx, s)
      const by = this.rest[3 * i + 1] + s
      const bz = this.rest[3 * i + 2] + lookup(t.dz, s)
      const rx = R[0] * bx + R[1] * by + R[2] * bz
      const ry = R[3] * bx + R[4] * by + R[5] * bz
      const rz = R[6] * bx + R[7] * by + R[8] * bz
      const cx = this.pos[0] + rx
      const cy = this.pos[1] + ry
      const cz = this.pos[2] + rz
      // Wheel heading and axle, turned by the steering about the body's up axis.
      const sd = Math.sin(this.steer[i])
      const cd = Math.cos(this.steer[i])
      const fx = R[0] * sd + R[2] * cd, fy = R[3] * sd + R[5] * cd, fz = R[6] * sd + R[8] * cd
      const ax = R[0] * cd - R[2] * sd, ay = R[3] * cd - R[5] * sd, az = R[6] * cd - R[8] * sd

      // Sample the ground under the circle, and how it leans across the tread where it presses.
      let slope = 0
      let pressed = 0
      const standing = uz > 0.1
      if (standing) {
        for (let j = 0; j < ANGLES; j++) {
          const dx = SIN[j] * fx - COS[j] * ux
          const dy = SIN[j] * fy - COS[j] * uy
          const dz = SIN[j] * fz - COS[j] * uz
          // The height found above the rim is taken at the same height on the ray from the wheel's centre (as if level
          // in between; by at most LEVEL). On a hill this makes the slope 2 to 3 % steeper for the car than it is:
          // the climbs and descents of TEST_DRIVE 3.2 have been tuned with it since the first version.
          const lean = (SIN[j] * uz + COS[j] * fz) / Math.max(0.2, -dz)
          let weight = 0
          let right = 0, left = 0
          for (let k = 0; k < LINES; k++) {
            const w = ACROSS[k]
            // How far the ground stands above the circle here, straight up.
            const e = ground.height(cx + r * dx + w * ax, cy + r * dy + w * ay) - (cz + w * az + r * dz)
            const n = k * ANGLES + j
            const shift = -lean * (e > LEVEL ? LEVEL : e < -LEVEL ? -LEVEL : e)
            groundP[n] = r * SIN[j] + e * fz + shift * uz
            groundQ[n] = r * COS[j] - e * uz + shift * fz
            if (e > -0.002) weight += e + 0.002
            if (k === 0) right = e
            else left = e
          }
          slope += (weight * (left - right)) / (ACROSS[LINES - 1] - ACROSS[0])
          pressed += weight
        }
      }
      const o = 3 * i
      if (!standing || !press(groundP, groundQ)) {
        this.deflection[i] = 0
        this.load[i] = 0
        this.contactPoint[o] = cx
        this.contactPoint[o + 1] = cy
        this.contactPoint[o + 2] = cz - r
        this.normal[o] = 0
        this.normal[o + 1] = 0
        this.normal[o + 2] = 1
        this.vx[i] = 0
        this.vy[i] = 0
        continue
      }
      const depth = Pressed.deflection
      // Normal: the way the ground pushes in the wheel's plane, tipped by its slope across the tread.
      const nf = Pressed.forward, nu = Pressed.up, off = Pressed.across
      slope = pressed > 0 ? Math.max(-0.3, Math.min(0.3, slope / pressed)) : 0
      let nx = nu * ux + nf * fx - slope * ax
      let ny = nu * uy + nf * fy - slope * ay
      let nz = nu * uz + nf * fz - slope * az
      const nl = length3(nx, ny, nz)
      nx /= nl
      ny /= nl
      nz /= nl
      const px = cx - (r - depth) * nx + off * ax
      const py = cy - (r - depth) * ny + off * ay
      const pz = cz - (r - depth) * nz + off * az
      // Velocity of the contact patch: the body's point there, plus the corner's own travel.
      const qx = px - this.pos[0], qy = py - this.pos[1], qz = pz - this.pos[2]
      const tr = this.travelRate[i]
      const vpx = this.vel[0] + wy * qz - wz * qy + tr * ux
      const vpy = this.vel[1] + wz * qx - wx * qz + tr * uy
      const vpz = this.vel[2] + wx * qy - wy * qx + tr * uz
      // Along: the wheel's heading in the contact plane; across: normal × along (to the wheel's left).
      const fn = fx * nx + fy * ny + fz * nz
      let ex = fx - fn * nx, ey = fy - fn * ny, ez = fz - fn * nz
      const el = length3(ex, ey, ez)
      ex /= el
      ey /= el
      ez /= el
      const lx = ny * ez - nz * ey, ly = nz * ex - nx * ez, lz = nx * ey - ny * ex
      const closing = -(vpx * nx + vpy * ny + vpz * nz)
      this.deflection[i] = depth
      // The damping comes in with the first 5 mm, so a tyre coming down does not land with a step.
      this.load[i] = Math.max(0, (TYRE.stiffness * depth + TYRE.damping * closing * Math.min(1, depth / 0.005)) * Pressed.share)
      this.contactPoint[o] = px
      this.contactPoint[o + 1] = py
      this.contactPoint[o + 2] = pz
      this.normal[o] = nx
      this.normal[o + 1] = ny
      this.normal[o + 2] = nz
      this.along[o] = ex
      this.along[o + 1] = ey
      this.along[o + 2] = ez
      this.across[o] = lx
      this.across[o + 1] = ly
      this.across[o + 2] = lz
      this.vx[i] = vpx * ex + vpy * ey + vpz * ez
      this.vy[i] = vpx * lx + vpy * ly + vpz * lz
      this.surface[i] = ground.surface(px, py)
      this.grip[i] = isLoose(this.surface[i]) ? patchyGrip(px, py) : 1
    }
  }

  /** Advances the body and corners by h seconds with the tyre forces in `fx`, `fy`. */
  integrate(h: number, ground: Ground) {
    if (this.righting > 0) {
      this.stepRighting(h, ground)
      return
    }
    const R = this.R
    const M = VEHICLE.mass
    const Ms = this.sprung
    const ux = R[1], uy = R[4], uz = R[7]
    const o0 = this.omega[0], o1 = this.omega[1], o2 = this.omega[2]
    const wx = R[0] * o0 + R[1] * o1 + R[2] * o2
    const wy = R[3] * o0 + R[4] * o1 + R[5] * o2
    const wz = R[6] * o0 + R[7] * o1 + R[8] * o2
    // Gravity along the body's up axis (per kg).
    const gu = -G * uz
    let Fx = 0, Fy = 0, Fz = -Ms * G
    let Tx = 0, Ty = 0, Tz = 0
    const travel = this.travel
    const front = this.barRate.front * (travel[0] - travel[1])
    const rear = this.barRate.rear * (travel[2] - travel[3])
    for (let i = 0; i < 4; i++) {
      const t = this.tables[i]
      const s = travel[i]
      const bump = this.geometry.susp.travel.bump
      const rebound = this.geometry.susp.travel.rebound
      const ratio = lookup(t.damperRatio, s)
      let f = this.preload[i] + lookup(t.spring, s) + this.damping * damperForce(ratio * this.travelRate[i]) * ratio
      f += stopForce(s - bump) - stopForce(-rebound - s)
      f += i === 0 ? front : i === 1 ? -front : i === 2 ? rear : -rear
      this.suspForce[i] = f
      this.atStop[i] = s > bump - 0.003 ? 1 : s < -rebound + 0.003 ? -1 : 0
      // Attachment: the wheel centre's place on the body.
      const bx = this.rest[3 * i], by = this.rest[3 * i + 1] + s, bz = this.rest[3 * i + 2]
      const ax = R[0] * bx + R[1] * by + R[2] * bz
      const ay = R[3] * bx + R[4] * by + R[5] * bz
      const az = R[6] * bx + R[7] * by + R[8] * bz
      this.attach[3 * i] = ax
      this.attach[3 * i + 1] = ay
      this.attach[3 * i + 2] = az
      // Tyre force: load along the normal, fx and fy in the contact plane.
      const o = 3 * i
      const n = this.load[i]
      const tfx = n * this.normal[o] + this.fx[i] * this.along[o] + this.fy[i] * this.across[o]
      const tfy = n * this.normal[o + 1] + this.fx[i] * this.along[o + 1] + this.fy[i] * this.across[o + 1]
      const tfz = n * this.normal[o + 2] + this.fx[i] * this.along[o + 2] + this.fy[i] * this.across[o + 2]
      const tup = tfx * ux + tfy * uy + tfz * uz
      // The corner along the body's up axis: tyre, suspension and its own weight (applied below).
      const m = this.unsprung[i]
      this.cornerForce[i] = tup - f + m * gu
      // Body: the suspension force at the attachment, the tyre's in-plane force at the contact point, and the
      // corner's weight across the body's up axis (the arms carry it).
      const ix = tfx - tup * ux - m * gu * ux
      const iy = tfy - tup * uy - m * gu * uy
      const iz = tfz - tup * uz - m * G - m * gu * uz
      const sx = f * ux, sy = f * uy, sz = f * uz
      Fx += sx + ix
      Fy += sy + iy
      Fz += sz + iz
      Tx += ay * sz - az * sy
      Ty += az * sx - ax * sz
      Tz += ax * sy - ay * sx
      const cx = this.contactPoint[o] - this.pos[0], cy = this.contactPoint[o + 1] - this.pos[1], cz = this.contactPoint[o + 2] - this.pos[2]
      Tx += cy * iz - cz * iy
      Ty += cz * ix - cx * iz
      Tz += cx * iy - cy * ix
    }
    // Air drag, at the centre of mass: what makes top speed in each gear (zone 10).
    const drag = 0.5 * VEHICLE.air.density * VEHICLE.air.cda * length3(this.vel[0], this.vel[1], this.vel[2])
    Fx -= drag * this.vel[0]
    Fy -= drag * this.vel[1]
    Fz -= drag * this.vel[2]
    // The body's points on the ground (underbody and outline), then solids.
    this.stepCount++
    const pts = this.points
    let floor = 0, fl0 = 0, fl1 = 0, fl2 = 0, fl3 = 0, fl4 = 0, fl5 = 0
    let face = 0, fa0 = 0, fa1 = 0, fa2 = 0, fa3 = 0, fa4 = 0, fa5 = 0
    for (let k = 0; k < pts.length; k++) {
      if (this.nextLook[k] > this.stepCount) continue
      const p0 = pts[k].point
      const bx = p0[0] - this.cg[0], by = p0[1] - this.cg[1], bz = p0[2] - this.cg[2]
      const ax = R[0] * bx + R[1] * by + R[2] * bz
      const ay = R[3] * bx + R[4] * by + R[5] * bz
      const az = R[6] * bx + R[7] * by + R[8] * bz
      const vx = this.vel[0] + wy * az - wz * ay
      const vy = this.vel[1] + wz * ax - wx * az
      const vz = this.vel[2] + wx * ay - wy * ax
      let px = this.pos[0] + ax, py = this.pos[1] + ay
      const pz = this.pos[2] + az
      let hp = ground.height(px, py)
      // Near the ground, the point looks over the patch of body it stands for, and meets the highest ground under it.
      const patch = pts[k].patch
      if (patch && pz - hp < NEAR) {
        const cx = px, cy = py
        for (let c = 0; c < 4; c++) {
          const sx = c & 1 ? patch[0] : -patch[0], sz = c & 2 ? patch[1] : -patch[1]
          const qx = cx + R[0] * sx + R[2] * sz, qy = cy + R[3] * sx + R[5] * sz
          const hq = ground.height(qx, qy)
          if (hq > hp) { hp = hq; px = qx; py = qy }
        }
      }
      const pen = hp - pz
      let fn = 0
      if (pen > 0) {
        fn = bodyOnGround(ground, px, py, pz, hp, this.pos[0], this.pos[1], vx, vy, vz, k < this.geometry.underbody.length ? VEHICLE.underbody : VEHICLE.body, this.touchKind[k])
        this.touchKind[k] = touch[4]
        if (fn > 0) {
          const rx = px - this.pos[0], ry = py - this.pos[1]
          const tx = ry * touch[2] - az * touch[1], ty = az * touch[0] - rx * touch[2], tz = rx * touch[1] - ry * touch[0]
          if (touch[3] > 0.7) {
            // Ground under the floor: summed apart, so the floor as a whole can give (below).
            floor += fn
            fl0 += touch[0]; fl1 += touch[1]; fl2 += touch[2]; fl3 += tx; fl4 += ty; fl5 += tz
            this.floorTouch[k] = 1
          } else {
            face += fn
            fa0 += touch[0]; fa1 += touch[1]; fa2 += touch[2]; fa3 += tx; fa4 += ty; fa5 += tz
            this.floorTouch[k] = 2
          }
        }
        if (!this.underbodyTouch[k]) this.events.push({ kind: 'underbody', index: k })
        this.nextLook[k] = this.stepCount + 1
      } else {
        this.nextLook[k] = this.stepCount + lookAgain(ground, px, py, pz, hp, vx, vy, vz, h)
      }
      this.underbodyTouch[k] = pen > 0 ? 1 : 0
      if (pen <= 0) this.touchKind[k] = 0
      this.underbodyLoad[k] = fn
      if (fn === 0) this.floorTouch[k] = 0
    }
    // The floor gives as a whole past `floorMost`, as each point does past `mostUp`: a stump under it cannot throw the car.
    // The faces (bumpers on a step, the body on a bank) likewise past `faceMost`.
    if (floor > 0) {
      const give = Math.min(1, VEHICLE.floorMost / floor)
      Fx += give * fl0; Fy += give * fl1; Fz += give * fl2; Tx += give * fl3; Ty += give * fl4; Tz += give * fl5
      if (give < 1) for (let k = 0; k < pts.length; k++) if (this.floorTouch[k] === 1) this.underbodyLoad[k] *= give
    }
    if (face > 0) {
      const give = Math.min(1, VEHICLE.faceMost / face)
      Fx += give * fa0; Fy += give * fa1; Fz += give * fa2; Tx += give * fa3; Ty += give * fa4; Tz += give * fa5
      if (give < 1) for (let k = 0; k < pts.length; k++) if (this.floorTouch[k] === 2) this.underbodyLoad[k] *= give
    }
    this.solidForce = 0
    if (--this.solidsClock <= 0) {
      this.solids = ground.solidsNear(this.pos[0], this.pos[1], 8)
      this.solidsClock = 50
    }
    if (this.solids.length) {
      for (let k = 0; k < HULL.length; k++) {
        const [x0, y0, z0] = HULL[k]
        const bx = x0 - this.cg[0], by = y0 - this.cg[1], bz = z0 - this.cg[2]
        const ax = R[0] * bx + R[1] * by + R[2] * bz
        const ay = R[3] * bx + R[4] * by + R[5] * bz
        const az = R[6] * bx + R[7] * by + R[8] * bz
        const px = this.pos[0] + ax, py = this.pos[1] + ay, pz = this.pos[2] + az
        for (const solid of this.solids) {
          if (!solidPush(solid, px, py, pz, this.pos[0], this.pos[1])) continue
          const vx = this.vel[0] + wy * az - wz * ay
          const vy = this.vel[1] + wz * ax - wx * az
          const vz = this.vel[2] + wx * ay - wy * ax
          const { stiffness, damping, friction } = VEHICLE.solid
          const vn = vx * push[0] + vy * push[1]
          const fn = Math.max(0, stiffness * push[2] - damping * vn)
          if (fn <= 0) continue
          // Friction along the face takes speed away too.
          const tx = vx - vn * push[0], ty = vy - vn * push[1]
          const tl = length3(tx, ty, vz)
          const slide = (friction * fn * Math.tanh(tl / 0.1)) / Math.max(tl, 1e-6)
          const gx = fn * push[0] - slide * tx
          const gy = fn * push[1] - slide * ty
          const gz = -slide * vz
          if (this.solidForce === 0 && fn > 2000 && !this.wasOnSolid) this.events.push({ kind: 'solid', index: k })
          this.solidForce += fn
          Fx += gx
          Fy += gy
          Fz += gz
          Tx += ay * gz - az * gy
          Ty += az * gx - ax * gz
          Tz += ax * gy - ay * gx
        }
      }
    }
    this.wasOnSolid = this.solidForce > 0

    // Accelerations: across the body's up axis the whole car's mass moves (the corners go with it); along it, the sprung.
    const fb0 = R[0] * Fx + R[3] * Fy + R[6] * Fz
    const fb1 = R[1] * Fx + R[4] * Fy + R[7] * Fz
    const fb2 = R[2] * Fx + R[5] * Fy + R[8] * Fz
    const ab0 = fb0 / M, ab1 = fb1 / Ms, ab2 = fb2 / M
    this.vel[0] += h * (R[0] * ab0 + R[1] * ab1 + R[2] * ab2)
    this.vel[1] += h * (R[3] * ab0 + R[4] * ab1 + R[5] * ab2)
    this.vel[2] += h * (R[6] * ab0 + R[7] * ab1 + R[8] * ab2)
    this.pos[0] += h * this.vel[0]
    this.pos[1] += h * this.vel[1]
    this.pos[2] += h * this.vel[2]
    // Rotation, in the body frame: I ω' = τ − ω × Iω.
    const tb0 = R[0] * Tx + R[3] * Ty + R[6] * Tz
    const tb1 = R[1] * Tx + R[4] * Ty + R[7] * Tz
    const tb2 = R[2] * Tx + R[5] * Ty + R[8] * Tz
    const Ix = VEHICLE.inertia.pitch, Iy = VEHICLE.inertia.yaw, Iz = VEHICLE.inertia.roll
    this.omega[0] += (h * (tb0 - (o1 * Iz * o2 - o2 * Iy * o1))) / Ix
    this.omega[1] += (h * (tb1 - (o2 * Ix * o0 - o0 * Iz * o2))) / Iy
    this.omega[2] += (h * (tb2 - (o0 * Iy * o1 - o1 * Ix * o0))) / Iz
    mulAxisAngleSmall(this.q, this.omega[0] * h, this.omega[1] * h, this.omega[2] * h)
    quatToMat(this.R, this.q)
    // Each corner relative to the body: its own force less the acceleration of the point it hangs from, along up.
    const al0 = (this.omega[0] - o0) / h, al1 = (this.omega[1] - o1) / h, al2 = (this.omega[2] - o2) / h
    const alx = R[0] * al0 + R[1] * al1 + R[2] * al2
    const aly = R[3] * al0 + R[4] * al1 + R[5] * al2
    const alz = R[6] * al0 + R[7] * al1 + R[8] * al2
    const aUp = ab1 // the body's own acceleration along up (its forces include gravity)
    for (let i = 0; i < 4; i++) {
      const ax = this.attach[3 * i], ay = this.attach[3 * i + 1], az = this.attach[3 * i + 2]
      // α × r and ω × (ω × r), along up.
      const tx = aly * az - alz * ay, ty = alz * ax - alx * az, tz = alx * ay - aly * ax
      const cx = wy * az - wz * ay, cy = wz * ax - wx * az, cz = wx * ay - wy * ax
      const kx = wy * cz - wz * cy, ky = wz * cx - wx * cz, kz = wx * cy - wy * cx
      const attachAccel = aUp + (tx + kx) * ux + (ty + ky) * uy + (tz + kz) * uz
      this.travelRate[i] += h * (this.cornerForce[i] / this.unsprung[i] - attachAccel)
      travel[i] += h * this.travelRate[i]
    }
    for (let i = 0; i < 4; i++) {
      if (this.atStop[i] === 1 && this.prevStop[i] !== 1) this.events.push({ kind: 'bumpStop', index: i })
      if (this.atStop[i] === -1 && this.prevStop[i] !== -1 && this.load[i] > 0) this.events.push({ kind: 'reboundStop', index: i })
      this.prevStop[i] = this.atStop[i]
    }
    this.watch(h, ground)
  }

  private wasOnSolid = false
  private readonly prevStop = new Int8Array(4)

  /** Rolled over, or in the sea: put the car back. */
  private watch(h: number, ground: Ground) {
    if (this.tilt > VEHICLE.rightAngle) this.tipped += h
    else this.tipped = 0
    if (this.tipped >= VEHICLE.rightAfter) {
      this.startRighting(ground)
      return
    }
    this.seaClock -= h
    if (this.seaClock <= 0) {
      this.seaClock = 0.05
      if (ground.inSea(this.pos[0], this.pos[1])) {
        // Back to where the car was a few seconds ago, at rest.
        const s = this.safe
        this.q.set(s.subarray(3, 7))
        quatToMat(this.R, this.q)
        this.reset(ground, s[0], s[1], this.heading)
        this.events.push({ kind: 'sea', index: -1 })
        return
      }
    }
    this.safeClock -= h
    if (this.safeClock <= 0 && this.load[0] + this.load[1] + this.load[2] + this.load[3] > 0) {
      this.safeClock = 2
      this.safe.set(this.safeNext)
      this.saveSafe(this.safeNext)
    }
  }

  private startRighting(ground: Ground) {
    this.tipped = 0
    this.righting = VEHICLE.rightTime
    this.saveSafe(this.rightFrom)
    // Where it will stand: on its wheels at the same place and heading.
    const R = this.R
    const heading = Math.atan2(R[5], R[2])
    const save = new Float64Array(this.q)
    const pos = new Float64Array(this.pos)
    this.reset(ground, pos[0], pos[1], Number.isFinite(heading) ? heading : 0)
    this.saveSafe(this.rightTo)
    this.q.set(save)
    this.pos.set(pos)
    quatToMat(this.R, this.q)
    this.righting = VEHICLE.rightTime
  }

  /** Turns the car gently back upright, with no physics, then lets it go at rest. */
  private stepRighting(h: number, ground: Ground) {
    this.righting = Math.max(0, this.righting - h)
    const t = 1 - this.righting / VEHICLE.rightTime
    const e = t * t * (3 - 2 * t)
    const a = this.rightFrom
    const b = this.rightTo
    for (let k = 0; k < 3; k++) this.pos[k] = a[k] + (b[k] - a[k]) * e
    // Lift it clear of the ground on the way.
    this.pos[2] += 0.6 * Math.sin(Math.PI * e)
    slerp(this.q, a, b, e)
    quatToMat(this.R, this.q)
    this.vel.fill(0)
    this.omega.fill(0)
    if (this.righting === 0) {
      this.reset(ground, b[0], b[1], this.heading)
      this.events.push({ kind: 'righted', index: -1 })
    }
  }

  /** True while the car is being set back upright. */
  get isRighting() {
    return this.righting > 0
  }
}

/** Shared result of `bodyOnGround`: the force on the body at the point, world, N; the normal's upward part; the kind of touch (1 under, 2 face). */
const touch = new Float64Array(5)
/** How far in towards the car's middle the ground is looked at to tell a step's face from ground under the body, m. */
const INWARD = 0.1
/** How far ahead (along the point's own path) the ground is looked at before a point is left alone a while, m. */
const AHEAD = 0.3
/** Within this of the ground a body point looks over its whole patch, m. */
const NEAR = 0.15

/**
 * The ground's push on a body point at (px, py, pz), with the ground at hp above it there (hp > pz), the car's middle at
 * (cx, cy) and the point moving at (vx, vy, vz). `was` is how the point touched last step (0 not, 1 ground under the
 * body, 2 a face). Fills `touch` (and its kind in touch[4]); returns the force along the ground's normal, N.
 *
 * A new touch is told by looking 10 cm in towards the car's middle. If the ground there is below the point, the point has
 * gone into the face of a step or a bank: the ground rises outward with the slope between the two, and on a face steeper
 * than 2:1 the depth is how far the point is past the face's edge (found by halving). Otherwise the point is over ground
 * that runs on under the body (a rock under the floor): its normal comes from the slope round the point, and the depth
 * from the height. A touch keeps its kind while it lasts: a bumper driven deep into a step at speed still meets a face
 * (its edge looked for up to 0.8 m in), and is not pushed up onto it. A spring and damper along the normal as for the
 * underbody points (`VEHICLE.underbody`), with sliding friction across it.
 */
function bodyOnGround(ground: Ground, px: number, py: number, pz: number, hp: number, cx: number, cy: number, vx: number, vy: number, vz: number,
  spring: { stiffness: number; damping: number; friction: number; most: number; mostUp?: number; rebound?: number }, was: number): number {
  let dx = cx - px, dy = cy - py
  const dl = length2(dx, dy)
  dx /= dl || 1
  dy /= dl || 1
  // Where inward the ground is below the point: at 10 cm for a new touch or ground under the body; further for a face.
  let reach = Math.min(INWARD, dl)
  let hi = ground.height(px + reach * dx, py + reach * dy)
  let inside = 0
  if (hi >= pz && was === 2) {
    for (let t = 2 * INWARD; t <= 8 * INWARD + 1e-9 && t <= dl; t *= 2) {
      const ht = ground.height(px + t * dx, py + t * dy)
      if (ht < pz) { inside = reach; reach = t; hi = ht; break }
      reach = t
    }
  }
  let nx: number, ny: number, nz: number, depth: number
  if (hi < pz && was !== 1) {
    // A face: the ground rises from (inward) to the point by k per metre outward.
    const k = (hp - hi) / reach
    const l = Math.sqrt(1 + k * k)
    nx = (k * dx) / l
    ny = (k * dy) / l
    nz = 1 / l
    if (k > 2 || inside > 0) {
      // Steep: how far past the face's edge, along the way in, by halving between the last high look and the low one.
      let a = inside, b = reach
      for (let j = 0; j < 6; j++) {
        const m = (a + b) / 2
        if (ground.height(px + m * dx, py + m * dy) > pz) a = m
        else b = m
      }
      depth = ((a + b) / 2) * k / l
    } else depth = (hp - pz) / l
    touch[4] = 2
  } else {
    // Ground under the body: its slope round the point.
    const e = 0.04
    const gx = (ground.height(px + e, py) - ground.height(px - e, py)) / (2 * e)
    const gy = (ground.height(px, py + e) - ground.height(px, py - e)) / (2 * e)
    const l = Math.sqrt(1 + gx * gx + gy * gy)
    nx = -gx / l
    ny = -gy / l
    nz = 1 / l
    depth = (hp - pz) / l
    touch[4] = 1
  }
  const { stiffness, damping, friction } = spring
  const most = nz > 0.7 ? spring.mostUp ?? spring.most : spring.most
  const vn = vx * nx + vy * ny + vz * nz
  let fn = Math.min(most, Math.max(0, stiffness * depth - damping * vn))
  // A body crumples: coming away from the ground it gives back only part of what pressed it in (`rebound`).
  if (vn > 0 && spring.rebound !== undefined) fn *= spring.rebound
  // Sliding across the normal.
  const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz
  const tl = length3(tx, ty, tz)
  const slide = (friction * fn * Math.tanh(tl / 0.05)) / Math.max(tl, 1e-6)
  touch[0] = fn * nx - slide * tx
  touch[1] = fn * ny - slide * ty
  touch[2] = fn * nz - slide * tz
  touch[3] = nz
  return fn
}

/**
 * Steps (of h seconds) a body point clear of the ground can be left alone: until it could have come down by its
 * clearance, or gone AHEAD along its path, whichever is sooner, and no more than 30. The clearance counts the ground
 * where the point will be then too, so a step or a rock just ahead is seen in time. Every step while within 5 mm.
 */
function lookAgain(ground: Ground, px: number, py: number, pz: number, hp: number, vx: number, vy: number, vz: number, h: number): number {
  const vh = length2(vx, vy)
  let n = Math.min(30, Math.floor(AHEAD / (vh * h + 1e-9)))
  if (n < 1) return 1
  const ha = ground.height(px + vx * n * h, py + vy * n * h)
  const clear = pz - Math.max(hp, ha) - 0.005
  if (clear <= 0) return 1
  n = Math.min(n, Math.floor(clear / ((Math.abs(vz) + 1) * h)))
  return n < 1 ? 1 : n
}

/** How far down from the hull's points the body's sides reach, m: what a boulder or a stump shorter than the bumper meets. */
const BODY_SIDE = 0.3

/** Shared result of `solidPush`: outward direction (x, y) and penetration depth. */
const push = new Float64Array(3)

/**
 * How far the point (px, py, pz) is inside a solid, and which way out (horizontally, towards the side the car's
 * centre (cx, cy) is on, so a fast car cannot be pushed through a thin wall). Fills `push`; false if outside.
 */
function solidPush(s: Solid, px: number, py: number, pz: number, cx: number, cy: number): boolean {
  if (s.shape === 'ellipsoid') {
    const [ex, ey, ez] = s.centre
    const [a, b, c] = s.radii
    if ((px - ex) * (px - ex) + (py - ey) * (py - ey) > Math.max(a * a, b * b) || pz < ez - c) return false
    // The body's side reaches down from the point: it meets the boulder where that is widest within reach.
    const up = Math.max(pz - BODY_SIDE, Math.min(pz, ez)) - ez
    const wide = 1 - (up * up) / (c * c)
    if (wide <= 0) return false
    const c0 = Math.cos(s.yaw), s0 = Math.sin(s.yaw)
    const w = Math.sqrt(wide), hx = a * w, hy = b * w
    const lx = c0 * (px - ex) + s0 * (py - ey), ly = -s0 * (px - ex) + c0 * (py - ey)
    const rho = length2(lx / hx, ly / hy)
    if (rho >= 1) return false
    // Out along the way its side faces there; from a point past its middle, out towards the car.
    const ox = c0 * (cx - ex) + s0 * (cy - ey), oy = -s0 * (cx - ex) + c0 * (cy - ey)
    const past = rho < 1e-6 || lx * ox + ly * oy < 0
    const qx = past ? ox : lx, qy = past ? oy : ly
    const ro = length2(qx / hx, qy / hy) || 1
    let nx = qx / (hx * hx), ny = qy / (hy * hy)
    const nl = length2(nx, ny) || 1
    nx /= nl
    ny /= nl
    // How far inside: from its outline in that direction, measured along the way out.
    push[2] = ((qx / ro - lx) * nx + (qy / ro - ly) * ny)
    push[0] = c0 * nx - s0 * ny
    push[1] = s0 * nx + c0 * ny
    return push[2] > 0
  }
  if (s.shape === 'cylinder') {
    if (pz < s.z0 || pz - (s.low ? BODY_SIDE : 0) > s.z1) return false
    let dx = px - s.x
    let dy = py - s.y
    const d = length2(dx, dy)
    if (d >= s.radius) return false
    // Push out on the car's side of the trunk.
    const ox = cx - s.x, oy = cy - s.y
    const ol = length2(ox, oy) || 1
    if (d < 1e-6 || dx * ox + dy * oy < 0) {
      dx = ox / ol
      dy = oy / ol
      push[2] = s.radius + Math.max(0, -( (px - s.x) * dx + (py - s.y) * dy))
    } else {
      dx /= d
      dy /= d
      push[2] = s.radius - d
    }
    push[0] = dx
    push[1] = dy
    return true
  }
  if (s.shape === 'box') {
    const [bx, by, bz] = s.centre
    const [sx, sy, sz] = s.size
    if (pz < bz - sz / 2 || pz > bz + sz / 2) return false
    // Outside the circle round it.
    if ((px - bx) * (px - bx) + (py - by) * (py - by) > (sx * sx + sy * sy) / 4) return false
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw)
    const lx = c * (px - bx) + sn * (py - by)
    const ly = -sn * (px - bx) + c * (py - by)
    const hx = sx / 2, hy = sy / 2
    if (Math.abs(lx) >= hx || Math.abs(ly) >= hy) return false
    // The face towards the car's centre.
    const ox = c * (cx - bx) + sn * (cy - by)
    const oy = -sn * (cx - bx) + c * (cy - by)
    const useX = Math.abs(ox) / hx > Math.abs(oy) / hy
    let nx = 0, ny = 0
    if (useX) {
      const side = ox >= 0 ? 1 : -1
      push[2] = hx - side * lx
      nx = side
    } else {
      const side = oy >= 0 ? 1 : -1
      push[2] = hy - side * ly
      ny = side
    }
    push[0] = c * nx - sn * ny
    push[1] = sn * nx + c * ny
    return true
  }
  // Wall: a polyline with a thickness.
  const pts = s.points
  const half = s.thickness / 2
  let found = false
  let bestDepth = 0
  // Nothing further than this from a segment can touch it (the tests below): most of a long barrier ends here.
  const reach = s.thickness + 1.5
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[i], p1 = pts[i + 1]
    const x0 = p0[0], x1 = p1[0]
    if ((px < x0 - reach && px < x1 - reach) || (px > x0 + reach && px > x1 + reach)) continue
    const y0 = p0[1], y1 = p1[1]
    if ((py < y0 - reach && py < y1 - reach) || (py > y0 + reach && py > y1 + reach)) continue
    const z0 = p0[2], z1 = p1[2]
    const ex = x1 - x0, ey = y1 - y0
    const len2 = ex * ex + ey * ey
    if (len2 < 1e-9) continue
    const t = Math.max(0, Math.min(1, ((px - x0) * ex + (py - y0) * ey) / len2))
    const base = z0 + (z1 - z0) * t
    if (pz < base || pz > base + s.height) continue
    const len = Math.sqrt(len2)
    // Normal to the segment, on the car's side.
    let nx = -ey / len, ny = ex / len
    if ((cx - x0) * nx + (cy - y0) * ny < 0) {
      nx = -nx
      ny = -ny
    }
    const along = t * len
    if (along <= 0 && (px - x0) * ex + (py - y0) * ey < -half * len) continue
    if (along >= len && (px - x1) * ex + (py - y1) * ey > half * len) continue
    const signed = (px - x0) * nx + (py - y0) * ny
    const depth = half - signed
    if (depth <= 0 || depth > s.thickness + 1.5) continue
    if (!found || depth > bestDepth) {
      found = true
      bestDepth = depth
      push[0] = nx
      push[1] = ny
      push[2] = depth
    }
  }
  return found
}

/** q = q ⊗ (small rotation by the body-frame vector (x, y, z)), normalised. */
function mulAxisAngleSmall(q: Float64Array, x: number, y: number, z: number) {
  const angle = length3(x, y, z)
  if (angle < 1e-15) return
  mulAxisAngle(q, x / angle, y / angle, z / angle, angle)
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3])
  q[0] /= l
  q[1] /= l
  q[2] /= l
  q[3] /= l
}

/** Spherical interpolation of the quaternions stored at a[3..6] and b[3..6] into q. */
function slerp(q: Float64Array, a: Float64Array, b: Float64Array, t: number) {
  let dot = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]
  let s = 1
  if (dot < 0) {
    dot = -dot
    s = -1
  }
  let ka = 1 - t
  let kb = t * s
  if (dot < 0.9995) {
    const th = Math.acos(dot)
    const sn = Math.sin(th)
    ka = Math.sin((1 - t) * th) / sn
    kb = (Math.sin(t * th) / sn) * s
  }
  for (let k = 0; k < 4; k++) q[k] = ka * a[3 + k] + kb * b[3 + k]
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3])
  for (let k = 0; k < 4; k++) q[k] /= l
}

/** Reads one corner's geometry into tables over its travel: spring force, damper ratio, wheel path. */
function cornerTable(c: SuspRigData['corners'][CornerId], rate: number): CornerTable {
  const spring = new Float64Array(TABLE_N)
  const damperRatio = new Float64Array(TABLE_N)
  const dx = new Float64Array(TABLE_N)
  const dz = new Float64Array(TABLE_N)
  const len = new Float64Array(TABLE_N + 2)
  const dmp = new Float64Array(TABLE_N + 2)
  const poses: CornerPose[] = []
  for (let k = -1; k <= TABLE_N; k++) {
    const pose = cornerPose(c, TABLE_MIN + k * TABLE_STEP)
    len[k + 1] = pose.spring
    dmp[k + 1] = pose.damper
    if (k >= 0 && k < TABLE_N) poses.push(pose)
  }
  const rest = cornerPose(c, 0)
  for (let k = 0; k < TABLE_N; k++) {
    // Motion ratio from the spring's length either side; spring force at the wheel = rate × compression × ratio.
    const ratio = (len[k] - len[k + 2]) / (2 * TABLE_STEP)
    spring[k] = rate * (rest.springRest - len[k + 1]) * ratio
    damperRatio[k] = (dmp[k] - dmp[k + 2]) / (2 * TABLE_STEP)
    dx[k] = poses[k].wheel.x - c.wheel[0]
    dz[k] = poses[k].wheel.z - c.wheel[2]
  }
  return { spring, damperRatio, dx, dz }
}
