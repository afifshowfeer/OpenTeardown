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
 *   tipped past 60° and at rest for a second is pushed back onto its wheels by forces (`RIGHTING`).
 *
 * Tyre forces are the caller's (testDrive.ts): it sets `fx`, `fy` per corner after `contact()` and before
 * `integrate()`, and owns the front wheel speeds through the driveline. Hot paths do not allocate.
 */

import { CORNERS, cornerPose, damperForce, loads, barAngle, RATES, type CornerId, type CornerPose, type StrutCorner, type SuspRigData } from './suspension.ts'
import { geometryFrom, type SteeringGeometry } from './steering.ts'
import { ACROSS, ANGLES, COS, LINES, press, Pressed, SIN } from './contactPatch.ts'
import { patchyGrip } from '@openteardown/drive/sim/looseGround.ts'
import { isLoose, TYRE } from './tyre.ts'
import type { Ground, HullSolid, Solid, SurfaceGrip } from '@openteardown/drive/world/ground.ts'
import { ASPHALT } from '@openteardown/drive/world/ground.ts'
import { length2, length3 } from '@openteardown/drive/world/lengths.ts'
import { carMass, shellFor, START, type Axles, type MassState } from './mass.ts'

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
  /** Bump and rebound stops: stiffness 0 at contact, 40 kN/m after 5 mm, 400 kN/m after 15 mm; coming off them they push with
   *  `rebound` of that (task 10 phase 4: before, they gave it all back, and a car dropped on one side hopped off its stops). */
  stop: { k1: 40_000, d1: 0.005, k2: 400_000, d2: 0.015, rebound: 0.3 },
  /** Solids: a soft spring with a lot of damping (TEST_DRIVE 4.7), N/m and N·s/m per touching point; coming away it pushes with
   *  `rebound` of the spring. All contacts follow `CONTACT`. */
  solid: { stiffness: 400_000, damping: 150_000, friction: 0.4, rebound: 0.3 },
  /** Underbody points on the ground: N/m, N·s/m, the sliding friction, and the share of the spring given back coming away. */
  underbody: { stiffness: 300_000, damping: 15_000, friction: 0.6, rebound: 0.3 },
  /** The rest of the body's outline on the ground (BODY): bumpers, floor, tank, exhaust; stiffer and better damped, so a bumper
   *  meeting rock at walking pace gives a few centimetres, not a bounce (world revamp 8B; illustrative). Coming away it pushes
   *  with `rebound` of its spring: it crumples rather than bounces. (Until task 10 phase 1 the floor and the faces also had a
   *  most they could push, 80 and 200 kN together, so a stump could not throw the car; but then a landing car went on into the
   *  ground. `CONTACT` keeps a stump from throwing it instead.) */
  body: { stiffness: 2_500_000, damping: 60_000, friction: 0.4, rebound: 0.3 },
  /** Tipped past this (radians) from the ground under it, and at rest (`rightStill`), for `rightAfter` seconds, the car is
   *  pushed back onto its wheels (`RIGHTING`). Until task 10 phase 1 it was tipped from the world's up and need not be at rest:
   *  a car on its wheels on a rock face steeper than 60° was "righted" onto the same face, again and again (157 of the 267
   *  rightings of a 150 km fuzz). Until phase 4 it was then turned upright in `rightTime` with the physics off, as an animation. */
  rightAngle: (60 * Math.PI) / 180,
  rightAfter: 1,
  /** At rest for righting: slower than this, m/s, and turning slower than this, rad/s (decision 9; *provisional*). */
  rightStill: { speed: 1, spin: 1 },
  /** Air drag: ½·ρ·CdA·v², the same 0.66 m² (Cd 0.36 × 1.83 m²) as the Drive view's road load, kg/m³ and m². */
  air: { density: 1.2, cda: 0.66 },
}

/**
 * Righting by forces (task 10 phase 4, decision 9): the physics runs throughout, and a helping push rolls the car back onto its
 * wheels, the way a few people would: a torque about the level line the car must turn about to stand (the ground's up × the
 * car's up; mostly its long axis, so it rolls over its side), steering its turning speed there to `speed` (less as it nears
 * upright) within `torque`, the car's other turning damped; and, while it is past `liftUntil` from upright, a lift at its centre
 * of `lift` of its weight, so it rolls on its edge instead of dragging it. Done when three tyres carry load within `done` of the
 * ground's up; after `giveUp` seconds it stops, and tries again the other way round once it has been at rest a second.
 * Figures *provisional*.
 */
export const RIGHTING = {
  speed: 1.6,
  torque: 14_000,
  /** How fast the turning speed is steered, 1/s. */
  gain: 8,
  lift: 0.45,
  liftUntil: (35 * Math.PI) / 180,
  done: (20 * Math.PI) / 180,
  giveUp: 5,
}

/**
 * One rule for every contact of the body, the ground's and the solids' (task 10 phase 1; PERF_PHYSICS_REVAMP decision 5).
 * Each touching point is a spring and damper on how deep it is, but
 * - all the contacts' damping together takes at most `damping` of an approach speed in one step (h·Σ c/m, m each contact's
 *   effective mass), their springs stay within `stiffness` (h²·Σ k/m) and their friction within `friction`: below these the
 *   explicit 1 kHz step is stable however many points touch (before, ten points on a wall made the car spin faster each step);
 * - a spring pushes its point out no faster than `pushOut`, and coming apart gives back only its contact's `rebound`, so a
 *   point found deep (a stump under the floor, a car set down in a bank) is eased out, never thrown;
 * - nothing caps the push otherwise, so a landing car stops at the ground, not half a metre into it;
 * - a point found deeper than `net` is moved out at once and counted (`Vehicle.rescues`): the safety net, never needed;
 * - a body point resting on the ground holds by static friction (it gives at most `stick` before it slides) up to its
 *   friction times its load; before, friction grew only with sliding speed, so a car resting on its nose crept downhill.
 * Figures *provisional* (2026-12-24).
 */
export const CONTACT = {
  damping: 0.5,
  stiffness: 1,
  friction: 0.5,
  pushOut: 1,
  /** Separating speed over which a contact's spring falls to its rebound share, m/s (smooth, so a resting contact does not chatter). */
  parting: 0.05,
  /** Sliding speed below which friction fades in, m/s. */
  slide: 0.05,
  /** How far a resting body point gives along the ground before its friction lets go, m: it holds, it does not creep. */
  stick: 0.005,
  net: 0.5,
  /** The body's ends' speed changing by more than this in one step, m/s, cancels every point's look-ahead (`lookAgain`). */
  jolt: 0.1,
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

/**
 * The rest of the body, above the hull (task 10 phase 1): roof, roof edges, glass, shoulders, bonnet, the ends' faces and the
 * tailgate, on the skin of model.glb (Body_*, Hood, the Panel_* skins and glass, Draco decoded: roof 1.53 m from z −1.65 to 0,
 * its edges 1.42 m at 0.68 out, the windscreen down to the bonnet at z 0.9, the bonnet 0.99 to 0.93, the sides 0.87 out to 1.1 m
 * high, the glass 0.75 out at 1.2 m, the tailgate from z −1.97 at 1.0 m to −1.75 at 1.4 m). About 0.4 m apart, so the ground or a
 * boulder or trunk under a car on its side or its roof cannot come up between them more than a few centimetres. They meet the
 * ground as BODY does and solids as HULL does. Before, nothing above the hull's 0.55 m met anything: a car on its side sank
 * onto the hull, and a boulder came up into its side 0.6 m, which the safety net caught 48 times at (-413, -50) (fuzz seed
 * 1101233419, a road start); a car on its roof sank 1.3 m into the ground until the underside's points came up out of it.
 * Car frame, as UNDERBODY; `patch` lies across the car (x) and along it (z), as BODY's.
 */
export const UPPER: UnderbodyPoint[] = (() => {
  const out: UnderbodyPoint[] = []
  const add = (name: string, x: number, y: number, z: number, patch: [number, number]) => {
    out.push({ name, point: [x, y, z], patch })
    if (x !== 0) out.push({ name, point: [-x, y, z], patch })
  }
  // The roof, its middle and edges.
  for (const [z, mid, edge] of [[-1.62, 1.49, 1.38], [-1.2, 1.52, 1.42], [-0.8, 1.53, 1.43], [-0.4, 1.53, 1.43], [-0.02, 1.51, 1.42]]) {
    add('roof', 0, mid, z, [0.17, 0.2])
    add('roof', 0.35, mid - 0.007, z, [0.17, 0.2])
    add('roof', 0.68, edge, z, [0.05, 0.2])
  }
  // The windscreen, the bonnet.
  for (const [z, mid, edge] of [[0.3, 1.38, 1.32], [0.6, 1.2, 1.19], [0.88, 1.03, 1.03]]) {
    add('windscreen', 0, mid, z, [0.3, 0.15])
    add('windscreen', 0.6, edge, z, [0.3, 0.15])
  }
  for (const [z, mid, edge] of [[1.15, 0.98, 0.96], [1.55, 0.96, 0.94], [1.9, 0.92, 0.9]]) {
    add('bonnet', 0, mid, z, [0.3, 0.2])
    add('bonnet', 0.6, edge, z, [0.3, 0.2])
  }
  // The ends' faces above the bumpers, and the tailgate.
  add('front', 0, 0.7, 2.04, [0.25, 0.02])
  add('front', 0.55, 0.7, 2.0, [0.25, 0.02])
  add('rear', 0, 0.7, -2.0, [0.25, 0.02])
  add('rear', 0.55, 0.7, -1.98, [0.25, 0.02])
  for (const [y, z] of [[1.0, -1.97], [1.2, -1.9], [1.4, -1.75]]) {
    add('tailgate', 0, y, z, [0.3, 0.02])
    add('tailgate', 0.6, y, z, [0.3, 0.02])
  }
  // The sides: shoulders along the whole car, and the glass along the cabin.
  for (const z of [-1.85, -1.45, -1.05, -0.65, -0.25, 0.15, 0.55, 0.95, 1.35, 1.75]) add('side', Math.abs(z) > 1.8 ? 0.84 : 0.87, 0.85, z, [0.05, 0.2])
  for (const z of [-1.6, -1.2, -0.8, -0.4, 0, 0.4]) add('side', 0.75, 1.2, z, [0.05, 0.2])
  // The sides below the hull, along the sills (not over the wheel arches): a car on its side came down by a boulder that came
  // up into it between the floor and the hull, 0.5 m, through the 0.35 m band there that nothing met (void.test.ts).
  for (const z of [-1.75, -1.0, -0.6, -0.2, 0.2, 0.6, 1.0, 1.75]) add('lower side', Math.abs(z) > 1.7 ? 0.84 : 0.85, 0.27, z, [0.05, 0.2])
  return out
})()

/** Points round the body's outline, car frame, checked against solids: bumper corners, bumper middles, doors. */
export const HULL: [number, number, number][] = [
  [0.8, 0.5, 2.0], [-0.8, 0.5, 2.0], [0, 0.5, 2.05],
  [0.8, 0.5, -1.98], [-0.8, 0.5, -1.98], [0, 0.5, -2.02],
  [0.86, 0.55, 0.9], [-0.86, 0.55, 0.9], [0.86, 0.55, -0.9], [-0.86, 0.55, -0.9],
]

/** The hull's outline round the car, as pairs of `HULL` indices: a post or a trunk is met anywhere along these edges, not only
 *  at the points. Before (task 10 phase 1), a 0.66 m post slipped through the 1.8 m between the side points into the car and
 *  was met from inside by the rear (the safety net, at (34, -78)). */
export const HULL_EDGES: [number, number][] = [[0, 2], [2, 1], [1, 7], [7, 9], [9, 4], [4, 5], [5, 3], [3, 8], [8, 6], [6, 0]]

/** Where a car set down is looked at for solids (`clearSolids`), car frame: the hull's points, its outline's edges every 0.3 m
 *  and a grid inside it every 0.25 m. Before (phase 1), only the points: fuzz starts set the car down straddling a 1.2 m
 *  boulder at (-397, -36), and over a 0.5 m post at (503, -454), between them. */
const OUTLINE_SAMPLES = new Float64Array((() => {
  const out: number[] = []
  for (const p of HULL) out.push(...p)
  for (const p of UPPER) out.push(...p.point)
  for (const [i, j] of HULL_EDGES) {
    const a = HULL[i], b = HULL[j]
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.3)
    for (let s = 1; s < steps; s++) out.push(...a.map((v, c) => v + ((b[c] - v) * s) / steps))
  }
  for (let x = -0.75; x <= 0.75 + 1e-9; x += 0.25) for (let z = -1.875; z <= 1.875 + 1e-9; z += 0.25) out.push(x, 0.5, z)
  return out
})())

/** What meets solids, car frame: the hull's points, then UPPER's, then the floor's (BODY's, from FLOOR_FROM on). The floor came
 *  last (task 10 phase 1, the 500 km fuzz): a 1 m post passed under the car's middle at (29, -42) as it came down off the yard's
 *  edge, and rose 0.77 m up into the body from below, met by nothing until the rear bumper's edge reached it (fuzz seed
 *  1200836104, the safety net). */
const SOLID_AT = new Float64Array([...HULL.flat(), ...UPPER.flatMap((p) => p.point), ...BODY.flatMap((p) => p.point)])
const SOLID_N = SOLID_AT.length / 3
const FLOOR_FROM = HULL.length + UPPER.length
/** Whether a solid could be under the floor: its middle, car frame, within this of the floor's outline across and along, m, plus
 *  its own reach. */
const FLOOR_X = 0.85, FLOOR_FRONT = 2.1, FLOOR_BACK = -2.05
/** Of this step's solids near, which could be under the floor (the floor's points look only at those). */
const UNDER = new Uint8Array(64)

/** How far down from the hull's points the body's sides reach, m: what a boulder or a stump shorter than the bumper meets. */
const BODY_SIDE = 0.3
/** The sills' bottom, m: the body reaches down from each point of SOLID_AT as far as here, at most BODY_SIDE. */
const SIDE_BOTTOM = 0.2
/** Of BODY_SIDE, how much reaches down from each point of SOLID_AT: all of it but from the sills' own row. */
const SOLID_REACH = Float64Array.from({ length: SOLID_N }, (_, k) => Math.min(1, Math.max(0, (SOLID_AT[3 * k + 1] - SIDE_BOTTOM) / BODY_SIDE)))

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

export type VehicleEventKind = 'bumpStop' | 'reboundStop' | 'underbody' | 'solid' | 'sea' | 'righted' | 'rescue'

export class Vehicle {
  readonly geometry: VehicleGeometry
  readonly damping: number
  /** The whole car's mass, kg; the sprung mass, its centre in the car frame (relative to the model's origin, changed in
   *  place) and its moments of inertia about it, kg·m²: as `VEHICLE` at the start, then from the parts, the fuel and the load
   *  (mass.ts, `setMass`). */
  mass: number
  sprung: number
  readonly cg: Float64Array
  readonly inertia = { roll: VEHICLE.inertia.roll, pitch: VEHICLE.inertia.pitch, yaw: VEHICLE.inertia.yaw }
  /** Fuel and load the mass was last set for. */
  massState: MassState = { ...START }
  private readonly axles: Axles
  private readonly shell: ReturnType<typeof shellFor>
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
  /** How each point touched last step: 0 not, 1 ground under the body, 2 a face (`bodyOnGround`). */
  private readonly touchKind: Uint8Array
  /** Force from solids on the body this step, N. */
  solidForce = 0
  /** Seconds tipped past 60°; seconds into the righting push, 0 when none; which way round it turns the car (±1, 0 the
   *  shorter); how many pushes have given up since the car last stood. */
  private tipped = 0
  private righting = 0
  private rightWay = 0
  private rightTries = 0
  /** Last place on solid ground, kept a few seconds back, for the sea. */
  private readonly safe = new Float64Array(8)
  private readonly safeNext = new Float64Array(8)
  private safeClock = 0
  private solids: Solid[] = []
  private solidsClock = 0
  private seaClock = 0
  /** Counts every `reset`, including the sea's and the righting's: the driveline's wheels must stop too. */
  resets = 0
  /** Times the safety net moved the car out of the ground or a solid (`CONTACT.net`): never, unless something is wrong. */
  rescues = 0
  /** This step's contacts (`integrate`): which point (a body point's index, or −1 − a hull point's), normal (world), depth, offset
   *  from the centre of mass (world), the point's velocity, its spring, damper, friction and rebound, and its effective mass. */
  private readonly cIndex: Int32Array
  private readonly cN: Float64Array
  private readonly cDepth: Float64Array
  private readonly cR: Float64Array
  private readonly cV: Float64Array
  private readonly cK: Float64Array
  private readonly cC: Float64Array
  private readonly cMu: Float64Array
  private readonly cReb: Float64Array
  private readonly cInvM: Float64Array
  private readonly cFt: Float64Array
  /** Each contact's friction (world, N, before the step's friction budget). */
  private readonly cF: Float64Array
  /** Each body point's give along the ground since it came to rest on it (world, m), and the last step it touched. */
  private readonly stick: Float64Array
  private readonly stuckAt: Int32Array
  /** Each hull point's solid (its centre's x and y), the last step it was in it, and the way it came in (`solidWay`). */
  private readonly faceKey = new Float64Array(2 * SOLID_N)
  private readonly faceStep = new Int32Array(SOLID_N).fill(-2)
  private readonly faceWhich = new Int32Array(SOLID_N)
  private readonly faceDepth = new Float64Array(SOLID_N)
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
    this.mass = M
    this.sprung = M - 2 * (mf + mr)
    this.axles = { front: fl.wheel[2], rear: zr, height: fl.wheel[1] }
    this.shell = shellFor(this.axles)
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
    this.points = [...geometry.underbody, ...BODY, ...UPPER]
    this.underbodyLoad = new Float64Array(this.points.length)
    this.underbodyTouch = new Uint8Array(this.points.length)
    this.nextLook = new Int32Array(this.points.length)
    this.touchKind = new Uint8Array(this.points.length)
    const most = this.points.length + 4 * SOLID_N + 2 * HULL_EDGES.length
    this.cIndex = new Int32Array(most)
    this.cN = new Float64Array(3 * most)
    this.cDepth = new Float64Array(most)
    this.cR = new Float64Array(3 * most)
    this.cV = new Float64Array(3 * most)
    this.cK = new Float64Array(most)
    this.cC = new Float64Array(most)
    this.cMu = new Float64Array(most)
    this.cReb = new Float64Array(most)
    this.cInvM = new Float64Array(most)
    this.cFt = new Float64Array(most)
    this.cF = new Float64Array(3 * most)
    this.stick = new Float64Array(3 * this.points.length)
    this.stuckAt = new Int32Array(this.points.length).fill(-2)
    quatToMat(this.R, this.q)
  }

  /**
   * Sets the car's mass, centre and moments for a fuel level and load (mass.ts). The body stays where it is and as it moves:
   * its centre moves within it, so its position and speed are moved with it. The springs' preload does not change: more
   * load and the car sits lower on them, as a real one does; standing loads (for `place`) follow the new weight.
   */
  setMass(state: MassState) {
    this.massState = state
    const c = carMass(state, this.axles, this.shell)
    const R = this.R, o = this.omega
    const d0 = c.cg[0] - this.cg[0], d1 = c.cg[1] - this.cg[1], d2 = c.cg[2] - this.cg[2]
    this.pos[0] += R[0] * d0 + R[1] * d1 + R[2] * d2
    this.pos[1] += R[3] * d0 + R[4] * d1 + R[5] * d2
    this.pos[2] += R[6] * d0 + R[7] * d1 + R[8] * d2
    // The new centre's speed: the old one's and the turning's, ω × d (body frame, then to the world).
    const v0 = o[1] * d2 - o[2] * d1, v1 = o[2] * d0 - o[0] * d2, v2 = o[0] * d1 - o[1] * d0
    this.vel[0] += R[0] * v0 + R[1] * v1 + R[2] * v2
    this.vel[1] += R[3] * v0 + R[4] * v1 + R[5] * v2
    this.vel[2] += R[6] * v0 + R[7] * v1 + R[8] * v2
    this.mass = c.mass
    this.sprung = c.sprung
    this.cg[0] = c.cg[0]; this.cg[1] = c.cg[1]; this.cg[2] = c.cg[2]
    this.inertia.roll = c.inertia.roll
    this.inertia.pitch = c.inertia.pitch
    this.inertia.yaw = c.inertia.yaw
    const { susp } = this.geometry
    const L = this.axles.front - this.axles.rear
    const sprungFront = (this.sprung * G * (c.cg[2] - this.axles.rear)) / L / 2
    const sprungRear = (this.sprung * G) / 2 - sprungFront
    CORNERS.forEach((id, i) => {
      const w = susp.corners[id].wheel
      // Left (x > 0) and right share the axle's weight by the centre's place across the track.
      const side = 0.5 + (w[0] > 0 ? 1 : -1) * (c.cg[0] / (2 * Math.abs(w[0])))
      this.staticLoad[i] = 2 * side * (id[0] === 'F' ? sprungFront : sprungRear) + this.unsprung[i] * G
      this.rest[3 * i] = w[0] - c.cg[0]
      this.rest[3 * i + 1] = w[1] - c.cg[1]
      this.rest[3 * i + 2] = w[2] - c.cg[2]
    })
  }

  /** Wheel centre at rest in the car frame (model origin), for corner i. */
  wheelRest(i: number, out: Float64Array | number[]) {
    out[0] = this.rest[3 * i] + this.cg[0]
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
    this.stuckAt.fill(-2)
    this.vel.fill(0)
    this.omega.fill(0)
    this.travel.fill(0)
    this.travelRate.fill(0)
    this.wheelSpeed.fill(0)
    this.righting = 0
    this.tipped = 0
    this.rightTries = 0
    this.nextLook.fill(0)
    this.touchKind.fill(0)
    const c = Math.cos(heading)
    const s = Math.sin(heading)
    // Ground under each wheel, with the car level; then fit pitch and roll and settle the height.
    const z = new Float64Array(4)
    for (let i = 0; i < 4; i++) {
      const lx = this.rest[3 * i] + this.cg[0]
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
      const lx = bx + this.cg[0]
      px += x + c * lz - s * lx - (R[0] * bx + R[1] * by + R[2] * bz)
      py += y + s * lz + c * lx - (R[3] * bx + R[4] * by + R[5] * bz)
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
    this.liftClear(ground)
    // Never inside a house, a trunk or a rock: moved out of it the shortest way, then onto the ground there.
    if (this.clearSolids(ground)) this.liftClear(ground)
    this.saveSafe(this.safe)
    this.saveSafe(this.safeNext)
    this.solidsClock = 0
  }

  /**
   * Raises the body until no point of it is in the ground (a rock or a bank under the body, a step under the bumper), each
   * point looking over its whole patch as the contacts do: before, a slope under a patch's corner left the nose 5 cm in it,
   * and the car started by being pushed out of the ground.
   */
  private liftClear(ground: Ground) {
    const R = this.R
    let into = 0
    for (const p of this.points) {
      const bx = p.point[0] - this.cg[0], by = p.point[1] - this.cg[1], bz = p.point[2] - this.cg[2]
      const px = this.pos[0] + R[0] * bx + R[1] * by + R[2] * bz, py = this.pos[1] + R[3] * bx + R[4] * by + R[5] * bz
      let gz = ground.height(px, py)
      const patch = p.patch
      if (patch) {
        for (let k = 0; k < 4; k++) {
          const sx = k & 1 ? patch[0] : -patch[0], sz = k & 2 ? patch[1] : -patch[1]
          gz = Math.max(gz, ground.height(px + R[0] * sx + R[2] * sz, py + R[3] * sx + R[5] * sz))
        }
      }
      into = Math.max(into, gz - (this.pos[2] + R[6] * bx + R[7] * by + R[8] * bz))
    }
    if (into > 0) this.pos[2] += into
  }

  /** Whether (x, y, z) is inside one of this step's solids other than `not`. Overwrites `push`. */
  private inOther(not: Solid, x: number, y: number, z: number): boolean {
    for (const s of this.solids) if (s !== not && solidPush(s, x, y, z, this.pos[0], this.pos[1])) return true
    return false
  }

  /** Whether any point of the outline (OUTLINE_SAMPLES), with the body moved by (dx, dy), is inside one of `solids`. */
  private hullInside(all: Solid[], dx: number, dy: number): boolean {
    const solids = this.solidsBy(all, dx, dy)
    if (!solids.length) return false
    const R = this.R
    const cx = this.pos[0] + dx, cy = this.pos[1] + dy
    for (let k = 0; k < OUTLINE_SAMPLES.length; k += 3) {
      const x0 = OUTLINE_SAMPLES[k], y0 = OUTLINE_SAMPLES[k + 1], z0 = OUTLINE_SAMPLES[k + 2]
      const bx = x0 - this.cg[0], by = y0 - this.cg[1], bz = z0 - this.cg[2]
      const px = cx + R[0] * bx + R[1] * by + R[2] * bz, py = cy + R[3] * bx + R[4] * by + R[5] * bz
      const pz = this.pos[2] + R[6] * bx + R[7] * by + R[8] * bz
      for (const solid of solids) if (solidPush(solid, px, py, pz, cx, cy) && push[2] > CLEAR_INSIDE) return true
    }
    return false
  }

  /** Of `solids`, those that could reach the car's outline with the car moved by (dx, dy), into `nearBy` (no point of the body
   *  is more than 2.45 m from its centre of mass). */
  private solidsBy(solids: Solid[], dx: number, dy: number): Solid[] {
    const cx = this.pos[0] + dx, cy = this.pos[1] + dy
    const near = this.nearBy
    near.length = 0
    for (const s of solids) {
      let x: number, y: number, r: number
      if (s.shape === 'cylinder') { x = s.x; y = s.y; r = s.radius }
      else if (s.shape === 'ellipsoid') { x = s.centre[0]; y = s.centre[1]; r = Math.max(s.radii[0], s.radii[1]) }
      else if (s.shape === 'box') { x = s.centre[0]; y = s.centre[1]; r = 0.5 * Math.hypot(s.size[0], s.size[1]) }
      else if (s.shape === 'hull') { x = s.x; y = s.y; r = s.r }
      else { near.push(s); continue }
      if (length2(x - cx, y - cy) < r + 2.6) near.push(s)
    }
    return near
  }
  private readonly nearBy: Solid[] = []

  /** Whether `s` could be under the floor (or beside it, the car on its side): a post, a trunk, a boulder or a box whose middle,
   *  in the car's frame, is within its own reach of the floor's outline. A wall is met where it crosses the outline. */
  private underFloor(s: Solid): boolean {
    let x: number, y: number, z: number, r: number
    if (s.shape === 'cylinder') { x = s.x; y = s.y; z = 0.5 * (s.z0 + s.z1); r = length2(s.radius, 0.5 * (s.z1 - s.z0)) }
    else if (s.shape === 'ellipsoid') { x = s.centre[0]; y = s.centre[1]; z = s.centre[2]; r = Math.max(s.radii[0], s.radii[1], s.radii[2]) }
    else if (s.shape === 'box') { x = s.centre[0]; y = s.centre[1]; z = s.centre[2]; r = 0.5 * Math.hypot(s.size[0], s.size[1], s.size[2]) }
    else if (s.shape === 'hull') { x = s.x; y = s.y; z = 0.5 * (s.z0 + s.z1); r = length2(s.r, 0.5 * (s.z1 - s.z0)) }
    else return false
    const R = this.R, dx = x - this.pos[0], dy = y - this.pos[1], dz = z - this.pos[2]
    const bx = R[0] * dx + R[3] * dy + R[6] * dz + this.cg[0], bz = R[2] * dx + R[5] * dy + R[8] * dz + this.cg[2]
    return Math.abs(bx) < FLOOR_X + r && bz < FLOOR_FRONT + r && bz > FLOOR_BACK - r
  }

  /**
   * Moves the whole body out of every solid it is inside (a car set down in a house, or found deep in one), the shortest
   * way level with the ground that leaves no hull point in any solid near: tried every 15 degrees, and along a box's own
   * sides. Pushing one point out at a time can push another in (two houses side by side). Whether it moved.
   */
  private clearSolids(ground: Ground): boolean {
    sideZ = BODY_SIDE * Math.max(0, this.R[7])
    const solids = ground.solidsNear(this.pos[0], this.pos[1], CLEAR_REACH)
    if (!solids.length || !this.hullInside(solids, 0, 0)) return false
    let best = Infinity, bx = 0, by = 0
    const tryWay = (ux: number, uy: number) => {
      // Out along (ux, uy): the first clear place in 0.25 m steps, then halved down to a centimetre.
      let t = 0.25
      while (t < best && t <= CLEAR_REACH && this.hullInside(solids, ux * t, uy * t)) t += 0.25
      if (t >= best || t > CLEAR_REACH) return
      let lo = t - 0.25, hi = t
      while (hi - lo > 0.01) {
        const mid = (lo + hi) / 2
        if (this.hullInside(solids, ux * mid, uy * mid)) lo = mid
        else hi = mid
      }
      best = hi; bx = ux; by = uy
    }
    for (let a = 0; a < 24; a++) tryWay(Math.cos((a * Math.PI) / 12), Math.sin((a * Math.PI) / 12))
    for (const solid of solids) {
      if (solid.shape === 'hull') {
        const pl = solid.planes
        for (let i = 0; i < pl.length; i += 3) tryWay(pl[i], pl[i + 1])
        continue
      }
      if (solid.shape !== 'box' && solid.shape !== 'ellipsoid') continue
      const c = Math.cos(solid.yaw), sn = Math.sin(solid.yaw)
      tryWay(c, sn); tryWay(-c, -sn); tryWay(-sn, c); tryWay(sn, -c)
    }
    if (best === Infinity) return false
    this.pos[0] += bx * (best + 0.05)
    this.pos[1] += by * (best + 0.05)
    this.solidsClock = 0
    return true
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

  /** Turns the body to `heading`, `pitch` (nose up) and `roll` (left side up), radians, keeping its place: for tests and tools. */
  pose(heading: number, pitch = 0, roll = 0) {
    poseQuaternion(this.q, heading, pitch, roll)
    quatToMat(this.R, this.q)
  }

  /** Angle between the body's up axis and the ground's under it (its slope over a metre each way), radians. */
  groundTilt(ground: Ground) {
    const x = this.pos[0], y = this.pos[1]
    const gx = (ground.height(x + 1, y) - ground.height(x - 1, y)) / 2
    const gy = (ground.height(x, y + 1) - ground.height(x, y - 1)) / 2
    const R = this.R
    return Math.acos(Math.max(-1, Math.min(1, (-gx * R[1] - gy * R[4] + R[7]) / Math.sqrt(gx * gx + gy * gy + 1))))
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
          // the climbs and descents of TEST_DRIVE 3.2 have been tuned with it since the first version. Not for a ray closer to
          // level than 30° (a wheel pitched far over, on a face): "level in between" there put the ground far along the ray and
          // tipped its push along the face, the way the car slid. Before (task 10 phase 1, the 500 km fuzz), up to 5 times the
          // gap: a car sliding nose first down the north-west cliffs at 19 m/s had its front tyre, held 0.10 m squeezed, give it
          // 10.5 kJ in 75 ms at (-437, 306) (fuzz seed 1301139288, a launch). Driving, every ray is steeper than that to 25° of pitch.
          const lean = (SIN[j] * uz + COS[j] * fz) / Math.max(0.5, -dz)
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
      // The damping comes in with the first 5 mm, so a tyre coming down does not land with a step. Squashed hard, coming up,
      // the spring beyond `hard` (and the rim's beyond `rim`) gives back only `rebound` of itself, eased in over `parting`.
      let spring = TYRE.stiffness * depth
      if (depth > TYRE.hard) {
        let over = TYRE.stiffness * (depth - TYRE.hard)
        if (depth > TYRE.rim) over += TYRE.rimStiffness * (depth - TYRE.rim)
        const giving = closing < 0 ? Math.min(1, -closing / CONTACT.parting) : 0
        spring = TYRE.stiffness * TYRE.hard + over * (1 - (1 - TYRE.rebound) * giving)
      }
      this.load[i] = Math.max(0, (spring + TYRE.damping * closing * Math.min(1, depth / 0.005)) * Pressed.share)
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
    const R = this.R
    const M = this.mass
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
    // The corners' first moment about the body's centre, world (Σ m·r over their wheel centres).
    let Sx = 0, Sy = 0, Sz = 0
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
      // The stops give back only `stop.rebound` of their spring coming off them (rubber, decision 5), eased in over `parting`.
      const rate = this.travelRate[i]
      const leave = 1 - (1 - VEHICLE.stop.rebound) * Math.min(1, Math.abs(rate) / CONTACT.parting)
      f += stopForce(s - bump) * (rate < 0 ? leave : 1) - stopForce(-rebound - s) * (rate > 0 ? leave : 1)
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
      // The wheel centre where its path has taken it (as `contact` has it): the corner's mass is there.
      const qx = bx + lookup(t.dx, s), qz = bz + lookup(t.dz, s)
      const wcx = R[0] * qx + R[1] * by + R[2] * qz
      const wcy = R[3] * qx + R[4] * by + R[5] * qz
      const wcz = R[6] * qx + R[7] * by + R[8] * qz
      Sx += this.unsprung[i] * wcx; Sy += this.unsprung[i] * wcy; Sz += this.unsprung[i] * wcz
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
      // corner's weight across the body's up axis (the arms carry it). That weight acts at the centre of mass, turning
      // nothing: across up the corners move with the body and are in its moments, so their weight is the body's, as the
      // body's own is. Until task 10 phase 4 it acted at the tyre's contact point, 0.55 m below the centre: a car pitching
      // in the air was turned back level by its own wheels' weight, its pitch rate 0.8 rad/s halved in 1.5 s
      // (tests/flight.test.ts).
      const ix = tfx - tup * ux
      const iy = tfy - tup * uy
      const iz = tfz - tup * uz
      const sx = f * ux, sy = f * uy, sz = f * uz
      Fx += sx + ix - m * gu * ux
      Fy += sy + iy - m * gu * uy
      Fz += sz + iz - m * G - m * gu * uz
      Tx += ay * sz - az * sy
      Ty += az * sx - ax * sz
      Tz += ax * sy - ay * sx
      const cx = this.contactPoint[o] - this.pos[0], cy = this.contactPoint[o + 1] - this.pos[1], cz = this.contactPoint[o + 2] - this.pos[2]
      Tx += cy * iz - cz * iy
      Ty += cz * ix - cx * iz
      Tz += cx * iy - cy * ix
      // The tyre's push along up acts at the contact point, the corner slides only along up, so the slide passes its turning
      // about the wheel centre to the body: (contact − wheel centre) × push. Nothing standing level (the contact is straight
      // below); leaning in a corner, the contact is 2 cm out from under the wheel centre. Until task 10 phase 4 left out, half
      // the roll the tyres left over cornering (tests/weightTransfer.test.ts).
      if (tup !== 0) {
        const ex = cx - wcx, ey = cy - wcy, ez = cz - wcz
        Tx += tup * (ey * uz - ez * uy)
        Ty += tup * (ez * ux - ex * uz)
        Tz += tup * (ex * uy - ey * ux)
      }
    }
    // Air drag, at the centre of mass: what makes top speed in each gear (zone 10).
    const drag = 0.5 * VEHICLE.air.density * VEHICLE.air.cda * length3(this.vel[0], this.vel[1], this.vel[2])
    Fx -= drag * this.vel[0]
    Fy -= drag * this.vel[1]
    Fz -= drag * this.vel[2]
    // The body's points on the ground (underbody and outline) and the hull's on solids: first where each touches, then the
    // forces of all of them together, by one rule (CONTACT).
    this.stepCount++
    const nc = this.findContacts(ground, wx, wy, wz, h)
    if (nc > 0) {
      this.contactForces(nc, h)
      Fx += cf[0]; Fy += cf[1]; Fz += cf[2]; Tx += cf[3]; Ty += cf[4]; Tz += cf[5]
    }
    if (this.righting > 0) {
      this.rightingPush(ground, wx, wy, wz)
      Fz += cf[2]; Tx += cf[3]; Ty += cf[4]; Tz += cf[5]
    }
    // Across the body's up axis the corners go with it, at their wheel centres, not at its centre: the body turns about its own
    // centre, so their weight and their being carried along there turn it, S × (g − a) across up (S their first moment, a the
    // body's acceleration across up). Nothing in free fall (a = g); braking or cornering, the 140 kg of wheels pulls at
    // wheel-centre height, not the body's centre's. Until task 10 phase 4 neither was there, and the tyres' forces balanced about
    // the body's centre (0.58 m up), not the whole car's (0.55 m): 7 % too much load moved braking, 18 % of the roll left over
    // cornering (tests/weightTransfer.test.ts).
    {
      const Fu = Fx * ux + Fy * uy + Fz * uz
      // g across up is (0, 0, −G) less its part along up, −G·uz·u.
      const dx = G * uz * ux - (Fx - Fu * ux) / M
      const dy = G * uz * uy - (Fy - Fu * uy) / M
      const dz = -G + G * uz * uz - (Fz - Fu * uz) / M
      Tx += Sy * dz - Sz * dy
      Ty += Sz * dx - Sx * dz
      Tz += Sx * dy - Sy * dx
    }
    this.wasOnSolid = this.solidForce > 0

    // Accelerations: across the body's up axis the whole car's mass moves (the corners go with it); along it, the sprung.
    const v0 = this.vel[0], v1 = this.vel[1], v2 = this.vel[2]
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
    const Ix = this.inertia.pitch, Iy = this.inertia.yaw, Iz = this.inertia.roll
    // The torques first; then the turning's own coupling (ω × Iω), scaled back to the turning energy it had, as a body turning
    // free of torques keeps it. Before (task 10 phase 1, the 500 km fuzz), both at once and explicit: whenever the car turned
    // about two of its axes together the coupling made energy, as the spin squared. A car spun to 21 rad/s by a nose strike
    // off the north-west cliffs gained 8 kJ in the air in 17 ms at (-529, 484) (fuzz seed 1301139040, a launch).
    const w0 = o0 + (h * tb0) / Ix, w1 = o1 + (h * tb1) / Iy, w2 = o2 + (h * tb2) / Iz
    const n0 = w0 - (h * w1 * w2 * (Iz - Iy)) / Ix
    const n1 = w1 - (h * w2 * w0 * (Ix - Iz)) / Iy
    const n2 = w2 - (h * w0 * w1 * (Iy - Ix)) / Iz
    const before = Ix * w0 * w0 + Iy * w1 * w1 + Iz * w2 * w2
    const after = Ix * n0 * n0 + Iy * n1 * n1 + Iz * n2 * n2
    const keep = after > 0 ? Math.sqrt(before / after) : 1
    this.omega[0] = n0 * keep
    this.omega[1] = n1 * keep
    this.omega[2] = n2 * keep
    mulAxisAngleSmall(this.q, this.omega[0] * h, this.omega[1] * h, this.omega[2] * h)
    quatToMat(this.R, this.q)
    // A jolt (a landing, a knock): the points left alone because they seemed far from the ground look again at once.
    const dv = Math.abs(this.vel[0] - v0) + Math.abs(this.vel[1] - v1) + Math.abs(this.vel[2] - v2)
    const dw = Math.abs(this.omega[0] - o0) + Math.abs(this.omega[1] - o1) + Math.abs(this.omega[2] - o2)
    if (dv + 2.5 * dw > CONTACT.jolt) this.nextLook.fill(0)
    // Each corner relative to the body: its own force less the body's acceleration along up. Not the turning's (α × r,
    // ω × (ω × r)): the corners turn with the body about the whole car's centre of mass, their weight in its inertia, so what
    // keeps them turning is inside the car. Before (task 10 phase 1), a car tumbling at 7 rad/s flung its wheels against
    // their stops and sloshed them front to back, and their pull moved and turned the whole car: off the sea cliff at
    // (-586, 391) it fell at 10.2 m/s², 23 kJ made in a second (a launch). In driving both terms are next to nothing.
    const aUp = ab1 // the body's own acceleration along up (its forces include gravity)
    for (let i = 0; i < 4; i++) {
      const attachAccel = aUp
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

  /**
   * Where the body touches this step: every body point the ground could have reached (the rest are left alone, `lookAgain`)
   * and every hull point inside a solid. Fills the contact arrays and returns how many; returns −1 when one was found deeper
   * than `CONTACT.net`, after the safety net has moved the car out instead.
   */
  private findContacts(ground: Ground, wx: number, wy: number, wz: number, h: number): number {
    const R = this.R
    sideZ = BODY_SIDE * Math.max(0, R[7])
    const pts = this.points
    const most = this.cDepth.length
    const nUnder = this.geometry.underbody.length
    let n = 0
    let worst = -1
    let worstDepth = CONTACT.net
    for (let k = 0; k < pts.length; k++) {
      this.underbodyLoad[k] = 0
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
      if (pen > 0) {
        groundTouch(ground, px, py, pz, hp, this.pos[0], this.pos[1], this.touchKind[k])
        this.touchKind[k] = touch[4]
        if (!this.underbodyTouch[k]) this.events.push({ kind: 'underbody', index: k })
        this.nextLook[k] = this.stepCount + 1
        if (n < most) {
          const spring = k < nUnder ? VEHICLE.underbody : VEHICLE.body
          this.cIndex[n] = k
          this.cN[3 * n] = touch[0]; this.cN[3 * n + 1] = touch[1]; this.cN[3 * n + 2] = touch[2]
          this.cDepth[n] = touch[3]
          this.cR[3 * n] = px - this.pos[0]; this.cR[3 * n + 1] = py - this.pos[1]; this.cR[3 * n + 2] = az
          this.cV[3 * n] = vx; this.cV[3 * n + 1] = vy; this.cV[3 * n + 2] = vz
          this.cK[n] = spring.stiffness; this.cC[n] = spring.damping; this.cMu[n] = spring.friction; this.cReb[n] = spring.rebound
          if (touch[3] > worstDepth) { worstDepth = touch[3]; worst = n }
          n++
        }
      } else {
        this.nextLook[k] = this.stepCount + lookAgain(ground, px, py, pz, hp, vx, vy, vz, h)
        this.touchKind[k] = 0
      }
      this.underbodyTouch[k] = pen > 0 ? 1 : 0
    }
    // Solids, met by the hull's points.
    this.solidForce = 0
    if (--this.solidsClock <= 0) {
      this.solids = ground.solidsNear(this.pos[0], this.pos[1], 8)
      this.solidsClock = 50
    }
    // Of those, the ones the body could reach this step (the rest are left alone: the same contacts, fewer looks).
    const near = this.solids.length ? this.solidsBy(this.solids, 0, 0) : this.solids
    if (near.length) {
      const sp = VEHICLE.solid
      const side = sideZ
      const nUnder = Math.min(near.length, UNDER.length)
      for (let i = 0; i < nUnder; i++) UNDER[i] = this.underFloor(near[i]) ? 1 : 0
      for (let k = 0; k < SOLID_N; k++) {
        sideZ = side * SOLID_REACH[k]
        const floor = k >= FLOOR_FROM
        const bx = SOLID_AT[3 * k] - this.cg[0], by = SOLID_AT[3 * k + 1] - this.cg[1], bz = SOLID_AT[3 * k + 2] - this.cg[2]
        const ax = R[0] * bx + R[1] * by + R[2] * bz
        const ay = R[3] * bx + R[4] * by + R[5] * bz
        const az = R[6] * bx + R[7] * by + R[8] * bz
        const px = this.pos[0] + ax, py = this.pos[1] + ay, pz = this.pos[2] + az
        if (k < HULL.length) { hullAt[3 * k] = ax; hullAt[3 * k + 1] = ay; hullAt[3 * k + 2] = az }
        for (let i = 0; i < near.length; i++) {
          if (n >= most) break
          if (floor && i < nUnder && !UNDER[i]) continue
          const solid = near[i]
          // A point still in the solid it was in last step goes out the way it came in.
          const kx = solid.shape === 'cylinder' || solid.shape === 'hull' ? solid.x : solid.shape === 'wall' ? solid.points[0][0] : solid.centre[0]
          const ky = solid.shape === 'cylinder' || solid.shape === 'hull' ? solid.y : solid.shape === 'wall' ? solid.points[0][1] : solid.centre[1]
          if (this.faceStep[k] === this.stepCount - 1 && this.faceKey[2 * k] === kx && this.faceKey[2 * k + 1] === ky) {
            solidWay = this.faceWhich[k]
            solidWas = this.faceDepth[k]
          }
          const inside = solidPush(solid, px, py, pz, this.pos[0], this.pos[1])
          const kept = solidWay
          solidWay = -1
          solidWas = 0
          if (!inside) continue
          if (push[6] >= 0) {
            // Coming in, a box's nearer side may lead straight into the next box of a wall built of boxes: then the other.
            // Still in, the other side when it is much nearer, unless that leads into the next box.
            const ox = push[0], oy = push[1], od = push[2], ax = push[4], ay = push[5], ad = push[6], f = push[7], af = push[8]
            // Never, coming in, a way out deeper than half the safety net's: a corner sliding along one bench into the next
            // laid end to end was sent out through the far side of that one, 0.5 m (phase 1, (-244, -381)).
            const still = kept >= 0
            if ((still || (ad < CONTACT.net / 2 && this.inOther(solid, px + ox * (od + 0.02), py + oy * (od + 0.02), pz))) && !this.inOther(solid, px + ax * (ad + 0.02), py + ay * (ad + 0.02), pz)) {
              push[0] = ax; push[1] = ay; push[2] = ad; push[7] = af
            } else {
              push[0] = ox; push[1] = oy; push[2] = od; push[7] = f
            }
            push[3] = 0
          }
          {
            this.faceKey[2 * k] = kx; this.faceKey[2 * k + 1] = ky
            this.faceStep[k] = this.stepCount; this.faceWhich[k] = push[7]; this.faceDepth[k] = push[2]
          }
          this.cIndex[n] = -1 - k
          this.cN[3 * n] = push[0]; this.cN[3 * n + 1] = push[1]; this.cN[3 * n + 2] = push[3]
          this.cDepth[n] = push[2]
          this.cR[3 * n] = ax; this.cR[3 * n + 1] = ay; this.cR[3 * n + 2] = az
          this.cV[3 * n] = this.vel[0] + wy * az - wz * ay
          this.cV[3 * n + 1] = this.vel[1] + wz * ax - wx * az
          this.cV[3 * n + 2] = this.vel[2] + wx * ay - wy * ax
          this.cK[n] = sp.stiffness; this.cC[n] = sp.damping; this.cMu[n] = sp.friction; this.cReb[n] = sp.rebound
          if (push[2] > worstDepth) { worstDepth = push[2]; worst = n }
          n++
        }
      }
      // Posts, trunks, stumps and boulders along the outline's edges between the points (those at a point are its own), with
      // the body's side reaching down from them as from the points.
      sideZ = side
      for (const solid of near) {
        if (solid.shape !== 'cylinder' && solid.shape !== 'ellipsoid' && !(solid.shape === 'hull' && solid.r < EDGE_SMALL)) continue
        const sx = (solid.shape === 'cylinder' || solid.shape === 'hull' ? solid.x : solid.centre[0]) - this.pos[0]
        const sy = (solid.shape === 'cylinder' || solid.shape === 'hull' ? solid.y : solid.centre[1]) - this.pos[1]
        for (let e = 0; e < HULL_EDGES.length; e++) {
          if (n >= most) break
          const i = 3 * HULL_EDGES[e][0], j = 3 * HULL_EDGES[e][1]
          const x0 = hullAt[i], y0 = hullAt[i + 1], z0 = hullAt[i + 2]
          const x1 = hullAt[j], y1 = hullAt[j + 1], z1 = hullAt[j + 2]
          const ex = x1 - x0, ey = y1 - y0
          const ee = ex * ex + ey * ey
          if (ee < 1e-6) continue
          const t = ((sx - x0) * ex + (sy - y0) * ey) / ee
          if (t <= 0 || t >= 1) continue
          const qx = x0 + t * ex, qy = y0 + t * ey, qz = z0 + t * (z1 - z0)
          const atZ = this.pos[2] + qz
          const el = Math.sqrt(ee)
          let nx = ey / el, ny = -ex / el
          if (nx * qx + ny * qy < 0) { nx = -nx; ny = -ny }
          // How far the solid reaches across the edge's line: its half-width along the edge's normal, less how far out past
          // the edge its middle is (negative: inside).
          let half: number, top: number
          if (solid.shape === 'cylinder') {
            if (atZ < solid.z0 || atZ - sideZ > solid.z1) continue
            if (length2(x0 - sx, y0 - sy) < solid.radius || length2(x1 - sx, y1 - sy) < solid.radius) continue
            half = solid.radius
            top = solid.z1
          } else if (solid.shape === 'hull') {
            if (atZ < solid.z0 || atZ - sideZ > solid.z1) continue
            const X = this.pos[0], Y = this.pos[1]
            if (inHull(solid, X + x0, Y + y0) || inHull(solid, X + x1, Y + y1)) continue
            // How far it reaches back across the edge's line from its middle: its corner furthest that way.
            half = 0
            for (const v of solid.points) half = Math.max(half, (solid.x - v[0]) * nx + (solid.y - v[1]) * ny)
            top = solid.z1
          } else {
            const [ex0, ey0, ez0] = solid.centre
            const [ra, rb, rc] = solid.radii
            const up = Math.max(atZ - sideZ, Math.min(atZ, ez0)) - ez0
            const wide = 1 - (up * up) / (rc * rc)
            if (wide <= 0) continue
            const w = Math.sqrt(wide), c0 = Math.cos(solid.yaw), s0 = Math.sin(solid.yaw)
            // An end inside it is that point's own contact.
            const ax0 = x0 - sx, ay0 = y0 - sy, ax1 = x1 - sx, ay1 = y1 - sy
            if (length2((c0 * ax0 + s0 * ay0) / (ra * w), (c0 * ay0 - s0 * ax0) / (rb * w)) < 1) continue
            if (length2((c0 * ax1 + s0 * ay1) / (ra * w), (c0 * ay1 - s0 * ax1) / (rb * w)) < 1) continue
            const lnx = c0 * nx + s0 * ny, lny = -s0 * nx + c0 * ny
            half = w * length2(ra * lnx, rb * lny)
            const qlx = c0 * (qx - sx) + s0 * (qy - sy), qly = c0 * (qy - sy) - s0 * (qx - sx)
            const dome = 1 - (qlx / ra) * (qlx / ra) - (qly / rb) * (qly / rb)
            top = dome > 0 ? ez0 + rc * Math.sqrt(dome) : -Infinity
          }
          const out = (sx - qx) * nx + (sy - qy) * ny
          let depth = half - out
          if (depth <= 0 || out < -half) continue
          // Or its top, when that is the nearer way out: the body's side come down onto a stump under it is held up by it,
          // not shoved its width sideways (fuzz seed 701221082, (-61, 457), a start).
          const onTop = top + sideZ - atZ
          const up = onTop < depth
          if (up) {
            if (onTop <= 0) continue
            depth = onTop
          }
          this.cIndex[n] = -1 - SOLID_N - e
          this.cN[3 * n] = up ? 0 : -nx; this.cN[3 * n + 1] = up ? 0 : -ny; this.cN[3 * n + 2] = up ? 1 : 0
          this.cDepth[n] = depth
          this.cR[3 * n] = qx; this.cR[3 * n + 1] = qy; this.cR[3 * n + 2] = qz
          this.cV[3 * n] = this.vel[0] + wy * qz - wz * qy
          this.cV[3 * n + 1] = this.vel[1] + wz * qx - wx * qz
          this.cV[3 * n + 2] = this.vel[2] + wx * qy - wy * qx
          this.cK[n] = sp.stiffness; this.cC[n] = sp.damping; this.cMu[n] = sp.friction; this.cReb[n] = sp.rebound
          if (depth > worstDepth) { worstDepth = depth; worst = n }
          n++
        }
      }
    }
    if (worst >= 0) {
      this.rescue(worst, ground)
      return -1
    }
    return n
  }

  /**
   * The forces of this step's `n` contacts on the body, all together (CONTACT), into `cf`: force and torque about the centre
   * of mass, world. Each contact's load goes into `underbodyLoad` (body points) or `solidForce` (hull points).
   */
  private contactForces(n: number, h: number) {
    const R = this.R
    const M = this.mass, Ms = this.sprung
    const Ix = this.inertia.pitch, Iy = this.inertia.yaw, Iz = this.inertia.roll
    const cN = this.cN, cR = this.cR, cV = this.cV
    // Each contact's effective mass along its normal, and what all the dampers and springs together could do in a step.
    let sumC = 0, sumK = 0
    for (let c = 0; c < n; c++) {
      const inv = invMass(R, M, Ms, Ix, Iy, Iz, cR[3 * c], cR[3 * c + 1], cR[3 * c + 2], cN[3 * c], cN[3 * c + 1], cN[3 * c + 2])
      this.cInvM[c] = inv
      sumC += this.cC[c] * inv
      sumK += this.cK[c] * inv
    }
    const scaleC = h * sumC > CONTACT.damping ? CONTACT.damping / (h * sumC) : 1
    const scaleK = h * h * sumK > CONTACT.stiffness ? CONTACT.stiffness / (h * h * sumK) : 1
    // Along each normal: the spring (eased out no faster than pushOut, giving back only its rebound coming apart), and the
    // damper. Then the friction each would give, and what it could do in a step.
    let sumT = 0
    for (let c = 0; c < n; c++) {
      const nx = cN[3 * c], ny = cN[3 * c + 1], nz = cN[3 * c + 2]
      const vx = cV[3 * c], vy = cV[3 * c + 1], vz = cV[3 * c + 2]
      const vn = vx * nx + vy * ny + vz * nz
      let spring = this.cK[c] * scaleK * this.cDepth[c]
      if (vn > 0) {
        const reb = this.cReb[c]
        const part = vn < CONTACT.parting ? 1 - vn / CONTACT.parting : 0
        spring *= (reb + (1 - reb) * part) * (vn < CONTACT.pushOut ? 1 - vn / CONTACT.pushOut : 0)
      }
      // No point is pushed out faster than pushOut within the step, even with all the contacts pushing together.
      const out = (CONTACT.pushOut - vn) / (h * this.cInvM[c] * n)
      if (spring > out) spring = out > 0 ? out : 0
      // The damper works both ways (it never pulls): it holds back an approach, and a slow parting too, so a point resting
      // on the edge of a step is not slid off it.
      const fn = Math.max(0, spring - this.cC[c] * scaleC * vn)
      this.cDepth[c] = fn // the depth is not needed again: the array now holds the normal force
      // Friction: against the sliding (full at `slide`), and for a body point against how far it has given since it came to
      // rest (full at `stick`), so it holds still up to its friction times its load; past that it slides, and its give is
      // carried along at that limit.
      const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz
      let ux = tx / CONTACT.slide, uy = ty / CONTACT.slide, uz = tz / CONTACT.slide
      const idx = this.cIndex[c]
      const st = this.stick, j = 3 * idx
      if (idx >= 0) {
        if (this.stuckAt[idx] === this.stepCount - 1) {
          st[j] += tx * h; st[j + 1] += ty * h; st[j + 2] += tz * h
          const sn = st[j] * nx + st[j + 1] * ny + st[j + 2] * nz
          st[j] -= sn * nx; st[j + 1] -= sn * ny; st[j + 2] -= sn * nz
        } else {
          st[j] = 0; st[j + 1] = 0; st[j + 2] = 0
        }
        this.stuckAt[idx] = this.stepCount
        ux += st[j] / CONTACT.stick; uy += st[j + 1] / CONTACT.stick; uz += st[j + 2] / CONTACT.stick
      }
      const ul = Math.sqrt(ux * ux + uy * uy + uz * uz)
      if (fn > 0 && ul > 1e-9) {
        const sat = ul > 1 ? 1 / ul : 1
        if (ul > 1 && idx >= 0) { st[j] *= sat; st[j + 1] *= sat; st[j + 2] *= sat }
        const f = this.cMu[c] * fn * sat
        this.cF[3 * c] = -f * ux; this.cF[3 * c + 1] = -f * uy; this.cF[3 * c + 2] = -f * uz
        this.cFt[c] = f * ul
        // As a damper on the sliding, its rate is f/slide along u: what it could do in a step goes into the budget.
        sumT += (f / CONTACT.slide) * invMass(R, M, Ms, Ix, Iy, Iz, cR[3 * c], cR[3 * c + 1], cR[3 * c + 2], ux / ul, uy / ul, uz / ul)
      } else this.cFt[c] = 0
    }
    const scaleT = h * sumT > CONTACT.friction ? CONTACT.friction / (h * sumT) : 1
    let Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0
    for (let c = 0; c < n; c++) {
      const nx = cN[3 * c], ny = cN[3 * c + 1], nz = cN[3 * c + 2]
      const vx = cV[3 * c], vy = cV[3 * c + 1], vz = cV[3 * c + 2]
      const fn = this.cDepth[c]
      let gx = fn * nx, gy = fn * ny, gz = fn * nz
      if (this.cFt[c] > 0) {
        gx += scaleT * this.cF[3 * c]; gy += scaleT * this.cF[3 * c + 1]; gz += scaleT * this.cF[3 * c + 2]
      }
      const rx = cR[3 * c], ry = cR[3 * c + 1], rz = cR[3 * c + 2]
      Fx += gx; Fy += gy; Fz += gz
      Tx += ry * gz - rz * gy; Ty += rz * gx - rx * gz; Tz += rx * gy - ry * gx
      const idx = this.cIndex[c]
      if (idx >= 0) this.underbodyLoad[idx] += fn
      else {
        if (this.solidForce === 0 && fn > 2000 && !this.wasOnSolid) this.events.push({ kind: 'solid', index: -1 - idx })
        this.solidForce += fn
      }
    }
    cf[0] = Fx; cf[1] = Fy; cf[2] = Fz; cf[3] = Tx; cf[4] = Ty; cf[5] = Tz
  }

  /**
   * The safety net (task 10 phase 1, step 4): contact `c` was found deeper than CONTACT.net in the ground or a solid. The car is
   * moved out along that contact's normal at once, its motion into it and its spin taken away, and it is counted, so the
   * fuzz and the tests can show it is never needed.
   */
  private rescue(c: number, ground: Ground) {
    const nx = this.cN[3 * c], ny = this.cN[3 * c + 1], nz = this.cN[3 * c + 2]
    if (this.cIndex[c] >= 0 || !this.clearSolids(ground)) {
      const d = this.cDepth[c] + 0.02
      this.pos[0] += nx * d
      this.pos[1] += ny * d
      this.pos[2] += nz * d
    } else this.liftClear(ground)
    const vn = this.vel[0] * nx + this.vel[1] * ny + this.vel[2] * nz
    if (vn < 0) {
      this.vel[0] -= vn * nx
      this.vel[1] -= vn * ny
      this.vel[2] -= vn * nz
    }
    this.omega.fill(0)
    this.rescues++
    this.events.push({ kind: 'rescue', index: this.cIndex[c] })
    this.nextLook.fill(0)
    this.stuckAt.fill(-2)
    this.solidsClock = 0
  }

  private wasOnSolid = false
  private readonly prevStop = new Int8Array(4)

  /** Rolled over, or in the sea: put the car back. */
  private watch(h: number, ground: Ground) {
    const still = VEHICLE.rightStill
    const v = this.vel, w = this.omega
    if (v[0] * v[0] + v[1] * v[1] + v[2] * v[2] < still.speed * still.speed && w[0] * w[0] + w[1] * w[1] + w[2] * w[2] < still.spin * still.spin &&
      this.groundTilt(ground) > VEHICLE.rightAngle) this.tipped += h
    else this.tipped = 0
    if (this.righting > 0) {
      this.righting += h
      const standing = (this.load[0] > 0 ? 1 : 0) + (this.load[1] > 0 ? 1 : 0) + (this.load[2] > 0 ? 1 : 0) + (this.load[3] > 0 ? 1 : 0) >= 3
      if (standing && this.groundTilt(ground) < RIGHTING.done) {
        this.righting = 0
        this.rightTries = 0
        this.tipped = 0
        this.events.push({ kind: 'righted', index: -1 })
      } else if (this.righting > RIGHTING.giveUp) {
        // Stuck (against a wall, in a ditch): let it be, and next time push the other way round.
        this.righting = 0
        this.tipped = 0
        this.rightTries++
        this.rightWay = this.rightTries % 2 ? -this.rightWay || -1 : this.rightWay
      }
    } else if (this.tipped >= VEHICLE.rightAfter) {
      this.tipped = 0
      this.righting = 1e-9
      if (this.rightTries === 0) this.rightWay = 0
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

  /**
   * The righting push this step (`RIGHTING`), into `cf`: the lift (world z) at [2] and the torque (world) at [3..5]. (wx, wy, wz)
   * is the body's turning, world.
   */
  private rightingPush(ground: Ground, wx: number, wy: number, wz: number) {
    const R = this.R
    const x = this.pos[0], y = this.pos[1]
    const gx = (ground.height(x + 1, y) - ground.height(x - 1, y)) / 2
    const gy = (ground.height(x, y + 1) - ground.height(x, y - 1)) / 2
    const gl = Math.sqrt(gx * gx + gy * gy + 1)
    const nx = -gx / gl, ny = -gy / gl, nz = 1 / gl
    const ux = R[1], uy = R[4], uz = R[7]
    // The way to turn: car up × ground up while it stands on its nose or tail; lying along the ground (on its roof or side),
    // or when told which way round, about the car's long axis: it rolls over its side, never end over end.
    let ax = uy * nz - uz * ny, ay = uz * nx - ux * nz, az = ux * ny - uy * nx
    const angle = Math.acos(Math.max(-1, Math.min(1, ux * nx + uy * ny + uz * nz)))
    let al = Math.sqrt(ax * ax + ay * ay + az * az)
    const fx = R[2], fy = R[5], fz = R[8]
    if (al < 0.2 || this.rightWay !== 0 || Math.abs(fx * nx + fy * ny + fz * nz) < 0.7) {
      // The car's long axis, the way round that brings its up towards the ground's (or `rightWay`).
      const along = fx * ax + fy * ay + fz * az
      const way = this.rightWay !== 0 ? this.rightWay : along >= 0 ? 1 : -1
      if (this.rightWay === 0) this.rightWay = way
      ax = way * fx; ay = way * fy; az = way * fz
      al = 1
    }
    ax /= al; ay /= al; az /= al
    // Steer the turning speed about that axis; damp the rest of the turning.
    const target = RIGHTING.speed * Math.min(1, angle / 0.6)
    const about = wx * ax + wy * ay + wz * az
    const I = this.inertia.roll + this.mass * 0.6
    let tq = RIGHTING.gain * I * (target - about)
    tq = Math.max(-RIGHTING.torque, Math.min(RIGHTING.torque, tq))
    const ox = wx - about * ax, oy = wy - about * ay, oz = wz - about * az
    const damp = RIGHTING.gain * this.inertia.roll
    let dx = -damp * ox, dy = -damp * oy, dz = -damp * oz
    const dl = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (dl > RIGHTING.torque) { dx *= RIGHTING.torque / dl; dy *= RIGHTING.torque / dl; dz *= RIGHTING.torque / dl }
    cf[2] = angle > RIGHTING.liftUntil ? RIGHTING.lift * this.mass * G : 0
    cf[3] = tq * ax + dx
    cf[4] = tq * ay + dy
    cf[5] = tq * az + dz
  }

  /** True while the car is being set back upright. */
  get isRighting() {
    return this.righting > 0
  }
}

/** Shared result of `groundTouch`: the ground's normal (world), how deep the point is along it, m, and the kind of touch (1 under, 2 face). */
const touch = new Float64Array(5)
/** The forces of all of a step's contacts, world: force, then torque about the centre of mass (`contactForces`). */
const cf = new Float64Array(6)
/** The hull's points this step, from the centre of mass, world (`findContacts`). */
const hullAt = new Float64Array(3 * HULL.length)
/** How far round a new touch the ground is looked at to tell a step's face from ground under the body, m. */
const INWARD = 0.1
/** How far ahead (along the point's own path) the ground is looked at before a point is left alone a while, m. */
const AHEAD = 0.3
/** Within this of the ground a body point looks over its whole patch, m. */
const NEAR = 0.15
/** A new touch deeper than this came in sideways (at 1 kHz a point would have to come down at 50 m/s), m. */
const NEW_DEEP = 0.05
/** How deep a hull point may be in a solid and still count as clear of it when the car is moved out (`clearSolids`), m, and
 *  how far it looks for solids and a way out. */
const CLEAR_INSIDE = 0.01
const CLEAR_REACH = 30

/**
 * How the ground meets a body point at (px, py, pz), with the ground at hp above it there (hp > pz) and the car's middle at
 * (cx, cy). `was` is how the point touched last step (0 not, 1 ground under the body, 2 a face). Fills `touch`: the normal,
 * the depth along it and the kind; the force is the contact rule's (`contactForces`).
 *
 * A face is told by looking round the point, on the car's side of it (never out through the far side of a thin bank), for
 * where the ground is below the point: within 10 cm for a new touch, and as far as 0.8 m for a face it was already on or a new
 * touch deeper than a point comes down in a step (`NEW_DEEP`: it came in sideways, over a step's edge). The way out is the
 * middle of the ways the ground is low, which is square to the face: a car scraping along a step's side is pushed off it, not
 * back along it. The ground rises outward with the slope between the two, and on a face steeper than 2:1 the depth is how far
 * the point is past the face's edge (found by halving). Otherwise the point is over ground that runs on under the body (a rock
 * under the floor): its normal comes from the slope round the point, and the depth from the height. A touch keeps its kind
 * while it lasts: a bumper driven deep into a step at speed still meets a face, and is not pushed up onto it.
 *
 * Before (task 10 phase 1) the way out was always towards the car's middle, looked at 10 cm in: scraping along the side of the
 * ramp at (40, -76), that ran along the face, so it was taken for ground under the body, 0.84 m deep (the safety net, and 13
 * falls of a 150 km fuzz there), or it pushed the car back along the face and let it in 8 cm.
 */
function groundTouch(ground: Ground, px: number, py: number, pz: number, hp: number, cx: number, cy: number, was: number) {
  let mx = cx - px, my = cy - py
  const dl = length2(mx, my)
  mx /= dl || 1
  my /= dl || 1
  let reach = 0, inside = 0, nx = 0, ny = 0, hi = hp
  if (was !== 1) {
    const far = was === 2 || (was === 0 && hp - pz > NEW_DEEP) ? 8 * INWARD : INWARD
    for (let r = INWARD / 4; r <= far + 1e-9; r *= 2) {
      let sx = 0, sy = 0, low = Infinity, lx = 0, ly = 0
      for (let a = 0; a < 16; a++) {
        const ax = AROUND[2 * a], ay = AROUND[2 * a + 1]
        if (ax * mx + ay * my < -1e-9) continue
        const ht = ground.height(px + r * ax, py + r * ay)
        if (ht < pz) {
          sx += ax; sy += ay
          if (ht < low) { low = ht; lx = ax; ly = ay }
        }
      }
      if (low < Infinity) {
        const sl = length2(sx, sy)
        nx = sl > 1e-6 ? sx / sl : lx
        ny = sl > 1e-6 ? sy / sl : ly
        hi = ground.height(px + r * nx, py + r * ny)
        // Where the low ways are not all on one side (a corner), the lowest of them.
        if (hi >= pz) { nx = lx; ny = ly; hi = low }
        reach = r
        break
      }
      inside = r
    }
  }
  if (reach > 0) {
    // A face: the ground rises from (outward) to the point by k per metre.
    const k = (hp - hi) / reach
    const l = Math.sqrt(1 + k * k)
    touch[0] = (k * nx) / l
    touch[1] = (k * ny) / l
    touch[2] = 1 / l
    if (k > 2 || inside > 0) {
      // Steep: how far past the face's edge, along the way out, by halving between the last high look and the low one.
      let a = inside, b = reach
      for (let j = 0; j < 6; j++) {
        const m = (a + b) / 2
        if (ground.height(px + m * nx, py + m * ny) > pz) a = m
        else b = m
      }
      touch[3] = ((a + b) / 2) * k / l
    } else touch[3] = (hp - pz) / l
    touch[4] = 2
  } else {
    // Ground under the body: its slope round the point.
    const e = 0.04
    const gx = (ground.height(px + e, py) - ground.height(px - e, py)) / (2 * e)
    const gy = (ground.height(px, py + e) - ground.height(px, py - e)) / (2 * e)
    const l = Math.sqrt(1 + gx * gx + gy * gy)
    touch[0] = -gx / l
    touch[1] = -gy / l
    touch[2] = 1 / l
    touch[3] = (hp - pz) / l
    touch[4] = 1
  }
}

/** Sixteen ways round, (cos, sin), for `groundTouch`. */
const AROUND = new Float64Array(32).map((_, i) => (i % 2 ? Math.sin : Math.cos)((Math.PI / 8) * (i >> 1)))

/**
 * The body's inverse effective mass at offset (rx, ry, rz) from its centre of mass along the unit direction (dx, dy, dz),
 * both world, 1/kg: how fast a push there along that way moves the point. Across the body's up axis the whole car moves,
 * along it the sprung mass (as `integrate`); the turning through the body's moments of inertia (pitch, yaw, roll).
 */
function invMass(R: Float64Array, M: number, Ms: number, Ix: number, Iy: number, Iz: number,
  rx: number, ry: number, rz: number, dx: number, dy: number, dz: number) {
  const du = R[1] * dx + R[4] * dy + R[7] * dz
  const ux = ry * dz - rz * dy, uy = rz * dx - rx * dz, uz = rx * dy - ry * dx
  const b0 = R[0] * ux + R[3] * uy + R[6] * uz, b1 = R[1] * ux + R[4] * uy + R[7] * uz, b2 = R[2] * ux + R[5] * uy + R[8] * uz
  return (1 - du * du) / M + (du * du) / Ms + (b0 * b0) / Ix + (b1 * b1) / Iy + (b2 * b2) / Iz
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

/**
 * The body's sides' reach (BODY_SIDE) as a height, for the car as it lies now (set at the start of `findContacts` and `clearSolids`): the sides run down the body's own axis, so
 * BODY_SIDE × the up axis's height, nothing on its side or upside down. Before (phase 1, 2,000 km fuzz), a car on its side
 * against a boulder was held to reach 0.3 m down from its hull edge to the boulder's top: 0.67 m deep, which the outline (the
 * safety net's check) did not agree with, so the net fired every 17 ms, 48 times, at (-413, -50).
 */
let sideZ = BODY_SIDE

/** Shared result of `solidPush`: outward direction (x, y), depth, 1 when the way out is up through the top; for a box, its
 *  other side's way out (x, y) and depth (−1 if none); the way used, and the box's other side (as `solidWay`). */
const push = new Float64Array(9)

/** The way out `solidPush` must take (`findContacts` keeps it while a point stays in a solid), −1 to choose: a box's side
 *  0 +x, 1 −x, 2 +y, 3 −y (its own axes); 4 up through the top; 5 a cylinder's or a boulder's side; 6 a cylinder's or a
 *  boulder's side, come into from beyond its middle as the car's centre sees it (a boulder under the car's rear half, met by
 *  the tail from behind), which a point never goes past; 16 + i the side of a wall's segment i. */
let solidWay = -1
/** How deep that point was in that solid last step, as `solidWay` (0 when it was not). */
let solidWas = 0

/**
 * How far the point (px, py, pz) is inside a solid, and which way out. A point coming in goes out by the side or the top
 * nearest to it then (of a box's sides only those facing the car's centre (cx, cy), so a fast car is never pushed out
 * through the far side of a thin wall), and `findContacts` keeps that way while it stays in (`solidWay`): a car come down
 * onto a house, a sheepfold or a boulder is held up by its top, one driven into its side is pushed back out of the side.
 * Before, the way out was always sideways, towards the car's centre: a car come down on a boulder was shoved off by as much
 * as the boulder's width, and a corner 9 cm past a house's side was pushed out through its front, 0.9 m away. Fills
 * `push`; false if outside.
 */
function solidPush(s: Solid, px: number, py: number, pz: number, cx: number, cy: number): boolean {
  push[3] = 0
  push[6] = -1
  if (s.shape === 'ellipsoid') {
    const [ex, ey, ez] = s.centre
    const [a, b, c] = s.radii
    if ((px - ex) * (px - ex) + (py - ey) * (py - ey) > Math.max(a * a, b * b) || pz < ez - c) return false
    // The body's side reaches down from the point: it meets the boulder where that is widest within reach.
    const up = Math.max(pz - sideZ, Math.min(pz, ez)) - ez
    const wide = 1 - (up * up) / (c * c)
    if (wide <= 0) return false
    const c0 = Math.cos(s.yaw), s0 = Math.sin(s.yaw)
    const w = Math.sqrt(wide), hx = a * w, hy = b * w
    const lx = c0 * (px - ex) + s0 * (py - ey), ly = -s0 * (px - ex) + c0 * (py - ey)
    const rho = length2(lx / hx, ly / hy)
    if (rho >= 1) return false
    // Out along the way its side faces there; a point already in and now past its middle, out towards the car (so a fast
    // car is not pushed out through the far side), unless the car's middle is over it too (a boulder under the car). A point just come in goes the nearest way: a car's side come down on a
    // stump from above, or one that slipped past it, is not shoved its whole width sideways (phase 1: the safety net at
    // (276, 498), a tipped car dropping onto a stump, 0.7 m).
    const ox = c0 * (cx - ex) + s0 * (cy - ey), oy = -s0 * (cx - ex) + c0 * (cy - ey)
    // Only a point that came in on the car's side (5) and was deep last step is ever past it (it moves a few centimetres a step):
    // one come in from beyond (6) goes out the way it came, and one just under the surface the nearest way, whichever side of
    // the middle the car's centre now is. Before (phase 1, fuzz), the tail of a car whose rear half came down over a boulder,
    // met by it from behind, was sent out at once through the whole boulder towards the car's centre, 1 m (at (84, 266), and 8
    // more), and so was a corner 4 cm into a small boulder that the spinning car's centre swung round past (at (-331, 18)): the
    // safety net.
    const behind = lx * ox + ly * oy < 0
    const past = rho < 1e-6 || (solidWay === 5 && behind && solidWas > 0.5 * Math.min(hx, hy) && length2(ox / hx, oy / hy) > 1)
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
    if (push[2] <= 0) return false
    // Or up onto the dome, for the body's side reaching down from the point: out square to the dome there, so a car pressed
    // against its flank is pushed off it as well as up (before, straight up only: a car driven slowly against a boulder at
    // (-397, -36) went on into its flank, 0.5 m, the safety net).
    const dome = 1 - (lx / a) * (lx / a) - (ly / b) * (ly / b)
    const zs = dome > 0 ? c * Math.sqrt(dome) : 0
    sideOrTop(dome > 0 ? ez + zs + sideZ - pz : Infinity, solidWay === 6 || (solidWay === -1 && behind) ? 6 : 5)
    if (push[7] === 4) {
      let gx = lx / (a * a), gy = ly / (b * b), gz = zs / (c * c)
      const gl = length3(gx, gy, gz) || 1
      gx /= gl
      gy /= gl
      gz /= gl
      push[0] = c0 * gx - s0 * gy
      push[1] = s0 * gx + c0 * gy
      push[3] = gz
      push[2] *= gz
    }
    return true
  }
  if (s.shape === 'cylinder') {
    if (pz < s.z0 || pz - sideZ > s.z1) return false
    let dx = px - s.x
    let dy = py - s.y
    const d = length2(dx, dy)
    if (d >= s.radius) return false
    // Out the nearest way; a point already in and past the trunk's middle, out on the car's side (as a boulder's).
    const ox = cx - s.x, oy = cy - s.y
    const ol = length2(ox, oy) || 1
    const behind = dx * ox + dy * oy < 0
    if (d < 1e-6 || (solidWay === 5 && behind && solidWas > 0.5 * s.radius && ol > s.radius)) {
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
    // Or up onto its top, for the body's side reaching down from the point (a stump a tipped car comes down on).
    sideOrTop(s.z1 - pz + sideZ, solidWay === 6 || (solidWay === -1 && behind) ? 6 : 5)
    return true
  }
  if (s.shape === 'box') {
    const [bx, by, bz] = s.centre
    const [sx, sy, sz] = s.size
    // The body's side reaches down from the point (BODY_SIDE): before, a stone wall standing 0.43 m out of a slope passed
    // under the hull's points, and the car drove onto it and straddled it.
    if (pz < bz - sz / 2 || pz - sideZ > bz + sz / 2) return false
    // Outside the circle round it.
    if ((px - bx) * (px - bx) + (py - by) * (py - by) > (sx * sx + sy * sy) / 4) return false
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw)
    const lx = c * (px - bx) + sn * (py - by)
    const ly = -sn * (px - bx) + c * (py - by)
    const hx = sx / 2, hy = sy / 2
    if (Math.abs(lx) >= hx || Math.abs(ly) >= hy) return false
    const top = bz + sz / 2
    const ox = c * (cx - bx) + sn * (cy - by)
    const oy = -sn * (cx - bx) + c * (cy - by)
    const fx = ox >= 0 ? 0 : 1, fy = oy >= 0 ? 2 : 3
    if (solidWay === 4) {
      boxSide(4, c, sn, lx, ly, hx, hy, top, pz)
      return true
    }
    if (solidWay >= 0) {
      // Still in: the side it came in by, unless the other side facing the car is less than half as deep (a corner that
      // caught the end of the next box of a wall by a centimetre is not driven along inside it): `findContacts` decides.
      const other = solidWay < 2 ? fy : fx
      boxSide(other, c, sn, lx, ly, hx, hy, top, pz)
      const ax = push[0], ay = push[1], ad = push[2]
      boxSide(solidWay, c, sn, lx, ly, hx, hy, top, pz)
      if (ad < 0.5 * push[2]) { push[4] = ax; push[5] = ay; push[6] = ad; push[8] = other }
      return true
    }
    // Coming in: the nearer of the two sides facing the car, and the other (for a wall built of boxes), or the top.
    const inX = hx - (fx === 0 ? lx : -lx), inY = hy - (fy === 2 ? ly : -ly)
    const face = inX < inY ? fx : fy, other = inX < inY ? fy : fx
    boxSide(other, c, sn, lx, ly, hx, hy, top, pz)
    push[4] = push[0]; push[5] = push[1]; push[6] = push[2]; push[8] = other
    boxSide(face, c, sn, lx, ly, hx, hy, top, pz)
    if (top - pz + sideZ < push[2]) {
      boxSide(4, c, sn, lx, ly, hx, hy, top, pz)
      push[6] = -1
    }
    return true
  }
  if (s.shape === 'hull') return hullPush(s, px, py, pz, cx, cy)
  // Wall: a polyline with a thickness.
  const pts = s.points
  const half = s.thickness / 2
  let found = false
  let bestDepth = 0
  let bestTop = Infinity
  let bestSeg = 0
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
    if (pz < base || pz - sideZ > base + s.height) continue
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
    // Past a segment's end only its thickness counts: before, at a corner (30, -62 by the old quarry), a point 1.2 m past the
    // end of the next segment's line was taken to be 1.2 m into it.
    if ((along <= 0 || along >= len) && signed < -half) continue
    // Past its far side it holds only a point already pushing on it, this segment (one going through it: at 1 kHz none passes a
    // wall unseen). One first found there came over the top (a nose come down behind a low wall on a bank): not this wall's.
    // Before (phase 1), on the wall at all: a corner sliding off the end of the yard wall's east side at (-29, -40) was claimed
    // by its north side, 1.1 m behind it, 1.13 m deep, the safety net.
    if (signed < -half && solidWay !== 16 + i) continue
    // The shallowest: at a corner, the segment whose line the car is merely beside does not claim the point.
    if (!found || depth < bestDepth) {
      found = true
      bestDepth = depth
      bestSeg = i
      push[0] = nx
      push[1] = ny
      push[2] = depth
    }
    // Over the wall itself, its top is a way out too (a car's nose come down onto a low wall on a bank).
    if (signed >= -half) bestTop = Math.min(bestTop, base + s.height - pz + sideZ)
  }
  if (found) sideOrTop(bestTop, 16 + bestSeg)
  return found
}

/**
 * A hull (a piece the world build worked out from a drawn object): as a box with any number of sides. A point coming in goes out
 * by the nearer of the sides facing the car's centre (all of them when its centre is over the piece), or up through the top
 * when that is nearer; while it stays in, the way it came (`solidWay`: 16 + i for side i, 4 the top), with the nearest other
 * facing side offered in push[4..6] for `findContacts` as a box's other side is. Fills `push`; false if outside.
 */
function hullPush(s: HullSolid, px: number, py: number, pz: number, cx: number, cy: number): boolean {
  if (pz < s.z0 || pz - sideZ > s.z1) return false
  if ((px - s.x) * (px - s.x) + (py - s.y) * (py - s.y) > s.r * s.r) return false
  const pl = s.planes, n = pl.length / 3
  const ox = cx - s.x, oy = cy - s.y
  let anyFacing = false
  for (let i = 0; i < n; i++) {
    if (pl[3 * i + 2] - pl[3 * i] * px - pl[3 * i + 1] * py <= 0) return false
    if (pl[3 * i] * ox + pl[3 * i + 1] * oy > 0) anyFacing = true
  }
  const top = s.z1 - pz + sideZ
  // The nearest and the next nearest facing side.
  let face = -1, faceD = Infinity, other = -1, otherD = Infinity
  for (let i = 0; i < n; i++) {
    if (anyFacing && pl[3 * i] * ox + pl[3 * i + 1] * oy <= 0) continue
    const d = pl[3 * i + 2] - pl[3 * i] * px - pl[3 * i + 1] * py
    if (d < faceD) { other = face; otherD = faceD; face = i; faceD = d }
    else if (d < otherD) { other = i; otherD = d }
  }
  push[3] = 0
  push[6] = -1
  if (solidWay === 4) {
    push[0] = 0; push[1] = 0; push[2] = top; push[3] = 1; push[7] = 4
    return true
  }
  if (solidWay >= 16 && solidWay - 16 < n) {
    // Still in: the side it came in by, the nearest other facing side offered when much shallower.
    const i = solidWay - 16
    push[0] = pl[3 * i]; push[1] = pl[3 * i + 1]; push[2] = pl[3 * i + 2] - pl[3 * i] * px - pl[3 * i + 1] * py; push[7] = solidWay
    const alt = face === i ? other : face, altD = face === i ? otherD : faceD
    if (alt >= 0 && altD < 0.5 * push[2]) { push[4] = pl[3 * alt]; push[5] = pl[3 * alt + 1]; push[6] = altD; push[8] = 16 + alt }
    return true
  }
  if (face < 0) return false
  if (top < faceD) {
    push[0] = 0; push[1] = 0; push[2] = top; push[3] = 1; push[7] = 4
    return true
  }
  push[0] = pl[3 * face]; push[1] = pl[3 * face + 1]; push[2] = faceD; push[7] = 16 + face
  if (other >= 0) { push[4] = pl[3 * other]; push[5] = pl[3 * other + 1]; push[6] = otherD; push[8] = 16 + other }
  return true
}

/** Whether (x, y) is inside the hull's footprint. */
function inHull(s: HullSolid, x: number, y: number): boolean {
  const pl = s.planes
  for (let i = 0; i < pl.length; i += 3) if (pl[i] * x + pl[i + 1] * y >= pl[i + 2]) return false
  return true
}

/** A hull narrower than this round its middle is met along the outline's edges too, as a post is (it could slip between points). */
const EDGE_SMALL = 0.9

/** The way out of a box through side `f` (as `solidWay`), for the point at (lx, ly) in its own axes, into `push`. */
function boxSide(f: number, c: number, sn: number, lx: number, ly: number, hx: number, hy: number, top: number, pz: number) {
  const nx = f === 0 ? 1 : f === 1 ? -1 : 0, ny = f === 2 ? 1 : f === 3 ? -1 : 0
  push[0] = c * nx - sn * ny
  push[1] = sn * nx + c * ny
  push[2] = f === 4 ? top - pz + sideZ : f < 2 ? hx - nx * lx : hy - ny * ly
  push[3] = f === 4 ? 1 : 0
  push[7] = f
}

/** A cylinder, a boulder or a wall: out of the side already in `push` (kept as `side`: 5, 6 or a wall's 16 + i), or up through
 *  the top with the point `depth` under it: as `solidWay` says, else the nearer. */
function sideOrTop(depth: number, side: number) {
  if (Number.isFinite(depth) && (solidWay === 4 || (solidWay < 5 && depth < push[2]))) {
    push[0] = 0
    push[1] = 0
    push[2] = depth
    push[3] = 1
    push[7] = 4
  } else push[7] = side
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
