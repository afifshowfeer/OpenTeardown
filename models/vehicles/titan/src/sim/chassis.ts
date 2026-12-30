/**
 * The truck's chassis (TRUCK.md 3.7, phase 6): the frame as a rigid body, four solid axles with heave and roll, the front
 * axles' leaf springs, dampers and anti-roll bars (axle.ts), the rear bogie's walking beams (bogie.ts), twin-steer steering
 * (steering.ts), the tyres (truckTyre.ts through tyrePatch.ts) and every point where the truck meets the ground and solids
 * (contactPoints.ts, by contact.ts's rule). It is the lane B half of contracts.ts: `ChassisModule`.
 *
 * **The frame** began as task 10's car body (aster-a1 src/sim/vehicle.ts `integrate`): its centre of mass (the sprung body's) in the
 * world, a quaternion, angular velocity in its own frame. Across its up axis the whole truck's mass moves (the axles go with it, held
 * by the springs' eyes); along it the sprung mass. Since task 13 phase 12 its turning is a rigid body's in full: the axles are masses at
 * their places, carried across and free along the up axis; the rear half turns against the front about the twist's axis; what pushes one
 * pushes back on the other (`masses`), with the pull of what goes round (`spinning`). So nothing gains energy in a crash or a tumble.
 *
 * **Each axle** has heave and roll against the frame (axle.ts). Along the frame's up axis it feels its tyres' loads, its
 * weight, its contact points' pushes, and its springs, stops and dampers; about its own centre, those forces' levers across
 * it, its anti-roll bar and the driveline's torque on its housing about the long axis (`housingRoll`). Like the car's corners,
 * its motion is relative: its acceleration less the frame's along up at its place (the frame's pitching and going round
 * with it), its roll less the frame's roll acceleration (its own roll inertia is not).
 *
 * Forces across the frame's up axis on an axle (the tyres' in-plane forces, a rock against a housing's side, the axle's
 * weight on a slope) go straight to the frame at the point where they act, as the car's arms carry its corners'.
 *
 * Not modelled here (TRUCK.md section 8): the housings' torque about their own axis (`housingTorque`: carried by the tyres'
 * forces at the ground; the wheels' own spin-up is the driveline's), axle wrap (`axles.pitch` stays 0), the kingpins' scrub
 * radius (the wheels turn about their own centres), righting after a roll-over and the sea (phase 7). Frame twist is optional.
 *
 * No 3D code. Nothing a step calls allocates. Every number that changes lives in one slice of the truck's state buffer
 * (contracts.ts `StateLayout`), so a replay copies it exactly; the solids near the truck are looked up again every 50 steps
 * (and after a state is copied in), from a radius wide enough that the same ones are found wherever in those steps it is asked.
 */

import type { Ground, Solid, SurfaceGrip } from '@openteardown/drive/world/ground.ts'
import { ASPHALT } from '@openteardown/drive/world/ground.ts'
import { AERO, AXLE_Z, BALLAST, CHASSIS, G, GEOMETRY, SUSPENSION, TYRE } from '../spec.ts'
import { AXLE, frontAxle, frontPair, newSeatForces, sideOf, type AxleState } from './axle.ts'
import { bogie } from './bogie.ts'
import { rearSpring } from './leafSpring.ts'
import {
  CONTACT, SOLID, groundTouch, length2, length3, lookAgain, push, solidPush, touch,
} from '@openteardown/drive/sim/contact.ts'
import { CONTACT_BODIES, CONTACT_PARTS, CONTACT_PART_OF, CONTACT_POINTS } from './contactPoints.ts'
import {
  AXLES, StateLayout, WHEELS,
  type AxlePose, type ChassisModule, type DrivelineOutput, type ExternalLoad, type StateSlice, type WheelLoads,
} from './contracts.ts'
import { ballastPart, sprungParts, sprungProps } from './massProps.ts'
import { PARTS } from '../spec.ts'
import { mulAxisAngleSmall, poseQuaternion, quatToMat } from './pose.ts'
import { moveHandwheel, wheelAngles, LOCK_TURNS } from './steering.ts'
import { isLoose, newTyreForce, patchyGrip, rollingCoefficient, slideShare, truckTyreForces, TRUCK_TYRE, type Patch, type Slip, type TyreForce } from './truckTyre.ts'
import { ACROSS, ANGLES, COS, LINES, Pressed, SIN, press } from './tyrePatch.ts'

// ---------------------------------------------------------------------------------------------------------------------
// Static loads
// ---------------------------------------------------------------------------------------------------------------------

/** A spring and a tyre (or two) in series, N/m. */
const series = (a: number, b: number) => 1 / (1 / a + 1 / b)

/** The trunnion's deflection under `extra` N past its empty static load (bogie.ts's progressive spring), m. */
function rearDeflection(extra: number) {
  let lo = -0.2, hi = 0.4
  for (let it = 0; it < 60; it++) {
    const mid = (lo + hi) / 2
    if (rearSpring(mid) > extra) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

/**
 * How a load P (N) at z (truck frame) on a rigid frame is shared: axle 1, axle 2 and the bogie, N, each its springs in series with
 * its tyres, the frame sinking and pitching; the bogie's progressive spring by its secant rate, iterated. As handCalc.ts's
 * `ballastShare`.
 */
function ballastSplit(P: number, z: number): [number, number, number] {
  const kf = 2 * series(SUSPENSION.frontSpring, TYRE.stiffness)
  let kt = SUSPENSION.rearSpring
  const zs = [AXLE_Z[0], AXLE_Z[1], GEOMETRY.bogieZ]
  let F: [number, number, number] = [0, 0, 0]
  for (let it = 0; it < 30; it++) {
    const k = [kf, kf, 2 * series(kt, 2 * TYRE.stiffness)]
    let s0 = 0, s1 = 0, s2 = 0
    for (let i = 0; i < 3; i++) { s0 += k[i]; s1 += k[i] * zs[i]; s2 += k[i] * zs[i] * zs[i] }
    const det = s0 * s2 - s1 * s1
    const w = (P * s2 - s1 * P * z) / det
    const th = (s0 * P * z - s1 * P) / det
    F = [k[0] * (w + th * zs[0]), k[1] * (w + th * zs[1]), k[2] * (w + th * zs[2])]
    const d = rearDeflection(F[2] / 2)
    if (d > 1e-6) kt = F[2] / 2 / d
  }
  return F
}

// ---------------------------------------------------------------------------------------------------------------------
// Points
// ---------------------------------------------------------------------------------------------------------------------

/** What a contact point moves with. */
export const Body = { Frame: 0, Axle1: 1, Axle2: 2, Axle3: 3, Axle4: 4, BeamL: 5, BeamR: 6, Ballast: 7, Ring: 8, FrameRear: 9 } as const

/** Whether a point moves with the frame's rear half (twisting with it, CHASSIS.twist): the frame behind the cut, the ballast. */
const onRear = (body: number) => body === Body.FrameRear || body === Body.Ballast
/** Whether a point moves with the frame (either half). */
const onFrameBody = (body: number) => body === Body.Frame || body === Body.FrameRear || body === Body.Ballast
const TWIST = CHASSIS.twist

/** Points round each tyre that meet solids (the patch meets the ground): `RING` round each of its two sidewalls' outer edge. */
const RING = 8
const RING_N = WHEELS * 2 * RING
/** How far round the solids are looked up, m, and how often, steps: the truck reaches 4.6 m from its middle, and in 50 steps at
 *  90 km/h moves 1.25 m. */
const SOLIDS_REACH = 12
const SOLIDS_EVERY = 50
/** The ground's height found above the rim is moved onto the ray from the wheel's centre by at most this, m (the car's LEVEL). */
const LEVEL = 0.03
/** The contact points are looked at in bundles against the solids (`reaching`): those of one body in a cube of this size, m. */
const BUNDLE = 0.8
/** Added to a bundle's reach, for rounding, m. */
const SLACK = 1e-3
/** How far from a wheel's centre the ground is looked at (`contact`), m. */
const PATCH_REACH = Math.hypot(TYRE.radius, Math.max(...Array.from(ACROSS, Math.abs))) + SLACK

/** The ground under one tyre, in its wheel's plane (tyrePatch.ts): filled afresh for each wheel. */
const groundP = new Float64Array(ANGLES * LINES)
const groundQ = new Float64Array(ANGLES * LINES)

export interface ChassisOptions {
  /** Ballast setting: 0 none, 1 half, 2 full (spec BALLAST). */
  ballast?: number
  /** The guards (spec GUARDS) fitted, as standard; false takes them off. */
  guards?: boolean
  /** The truck's state layout to reserve the chassis's slice in; the caller then calls `bind` with the allocated buffer.
   *  Left out, the chassis makes and binds its own (a bench, a test). */
  layout?: StateLayout
}

/**
 * After a jolt every point looks again, once, and until `BRACED_FOR` steps later each allows for coming down this much faster than
 * it does (`lookAgain`'s `spare`, 1 otherwise), m/s. So more jolts change nothing while they add up to less than that: a truck that
 * knocks against a rock jolts at every step for a while, and looking all round at each (5,700 heights) cost up to 2 ms a step.
 */
const BRACED = 4
const BRACED_FOR = 60

/** Scalars in the state slice (after the arrays), in this order. */
const SCALARS = ['handwheel', 'step', 'solidsAt', 'rescues', 'resets', 'tipped', 'bracedTo', 'shaken'] as const

/**
 * The chassis. Typical use, each body step of `BODY_STEP`:
 *
 *   chassis.steer(h, controls.steer)
 *   chassis.contact(ground)
 *   for each of SUBSTEPS: for each wheel i: chassis.tyreTorque(i, ω[i], h / SUBSTEPS, loads), brakes, the driveline's step
 *   chassis.wheelSpeed.set(driveline.wheelSpeed)
 *   chassis.integrate(h, ground, drivelineOut, external)
 */
export class Chassis implements ChassisModule {
  readonly ballast: number
  readonly guards: boolean
  /** The sprung body (frame, cab, engine, ballast): mass, kg, and its centre in the truck frame at rest, m. */
  readonly sprung: number
  readonly cg = new Float64Array(3)
  /** The whole truck's mass, kg; the inertia the frame turns with (about the sprung centre, truck axes: pitch X, yaw Y, roll Z). */
  readonly mass: number
  readonly inertia = new Float64Array(3)
  /** The frame's rear half (frame twist): its mass (kg), centre (truck frame x, y, m), roll inertia (kg·m²); the joint's
   *  stiffness (N·m/rad, 0 with the twist off) and damping (N·m·s/rad). */
  readonly rearMass: number
  readonly rearCg = new Float64Array(2)
  readonly rearInertia: number
  /** The sprung body's own inertias (pitch, yaw, roll), without the axles, as `inertia` holds them with, kg·m². */
  private readonly frameInertia = new Float64Array(3)
  /** The masses as the axles and the rear half stand now (`masses`), worked out each step. */
  private readonly now = {
    /** The first moments about the sprung centre, kg·m: all of it, and the part that has moved with the twist (the rear half's). */
    sx: 0, sy: 0, sz: 0, ry: 0,
    /** The rear half's centre from the twist's axis and from the sprung centre, m, and its roll inertia about itself, kg·m². */
    ex: 0, ey: 0, rx: 0, rz: 0, own: 0,
    /** The sprung body's inertias about its centre, kg·m²: pitch, yaw, roll (both halves), pitch with yaw, twist, twist with roll. */
    xx: 0, yy: 0, zz: 0, xy: 0, pp: 0, zp: 0,
  }
  /** The inverse of pitch's, yaw's, roll's and twist's masses together (4 x 4, symmetric), 1/(kg·m²). */
  private readonly inverse = new Float64Array(16)
  private readonly turn = new Float64Array(4)
  /** The pull of a turning frame's masses (`spinning`): on the frame, on the twist, and on each axle's travel. */
  private readonly spun = new Float64Array(7)
  private readonly axlePull = new Float64Array(AXLES)
  readonly twistStiffness: number
  readonly twistDamping: number
  /** Static load of each spring seat with the springs at rest, empty (front, by wheel index 0 to 3) and of each trunnion
   *  (left, right), N; and each wheel's static load with this ballast (the front pair sharing equally), N. */
  readonly preload = new Float64Array(WHEELS)
  readonly trunnionPreload = new Float64Array(2)
  readonly staticLoad = new Float64Array(WHEELS)
  /** Each axle's centre at rest (truck frame Y, m): the tyre's radius less its static deflection, empty, so that at rest the
   *  frame is level with every spring at its static place. The drawn model puts them all at the rolling radius (0.58 m): the
   *  front ones are 2 mm under it, the rear 1 cm over. */
  readonly restY = new Float64Array(AXLES)
  /** Each axle's heave at rest with this ballast (0 empty), m: where `reset` puts it, so a laden truck starts settled. */
  readonly restHeave = new Float64Array(AXLES)

  // ---- State: views into the state buffer (see `reserve`) ----
  /** The frame's centre of mass (world, m) and velocity (m/s); its rotation (w, x, y, z), and angular velocity (its own axes). */
  pos!: Float64Array
  vel!: Float64Array
  q!: Float64Array
  omega!: Float64Array
  /** Axles: heave (m, positive in bump), its rate; roll (rad, positive left up), its rate. */
  heave!: Float64Array
  heaveRate!: Float64Array
  roll!: Float64Array
  rollRate!: Float64Array
  /** Leaf friction's give: front seats by wheel index 0 to 3, then the two trunnions, m. */
  give!: Float64Array
  /** The frame's twist: the rear half's roll against the front half (rad, positive its left side up) and its rate. */
  twist!: Float64Array
  /** Each wheel's spin (rad/s, the driveline's, copied in each step) and its angle (rad, for drawing). */
  wheelSpeed!: Float64Array
  spin!: Float64Array
  /** Each tyre's patch stretch (x, y) and the slip its carcass has taken up (κ, tan α). */
  private patchState!: Float64Array
  private slipState!: Float64Array
  /** Per contact point: the step it is next looked at, how it touched (0 not, 1 ground under the body, 2 a face), the step it
   *  last touched and its give along the ground since (3), for friction's stick. */
  private nextLook!: Float64Array
  private touchKind!: Float64Array
  private stuckAt!: Float64Array
  private stick!: Float64Array
  /** Per point (contact points, then the tyres' rings): the solid it was last in (its centre's x, y), the step, the way out, the
   *  depth (contact.ts `SOLID`). */
  private faceKey!: Float64Array
  private faceStep!: Float64Array
  private faceWhich!: Float64Array
  private faceDepth!: Float64Array
  private scalars!: Float64Array

  // ---- Readouts, worked out afresh each step from the state ----
  /** Body to world rotation, row-major. */
  readonly R = new Float64Array(9)
  readonly axles: AxlePose = { heave: new Float64Array(AXLES), roll: new Float64Array(AXLES), pitch: new Float64Array(AXLES) }
  /** Each wheel's angle about its kingpin, rad, positive turning its front to the left; the turning centre's distance from the
   *  centre line (m, positive left; Infinity straight ahead). */
  readonly steerAngle = new Float64Array(WHEELS)
  turnRadius = Infinity
  /** Tyres: load along the contact normal (N), deflection (m), the contact point, its normal, along and across (world, 3 each),
   *  the patch's velocity along and across the wheel (m/s), the surface and how well the very spot grips. */
  readonly load = new Float64Array(WHEELS)
  readonly deflection = new Float64Array(WHEELS)
  readonly contactPoint = new Float64Array(3 * WHEELS)
  readonly normal = new Float64Array(3 * WHEELS)
  readonly along = new Float64Array(3 * WHEELS)
  readonly across = new Float64Array(3 * WHEELS)
  readonly vx = new Float64Array(WHEELS)
  readonly vy = new Float64Array(WHEELS)
  readonly surface: SurfaceGrip[] = new Array(WHEELS).fill(ASPHALT)
  readonly grip = new Float64Array(WHEELS).fill(1)
  /** The tyre forces the body takes this step (averaged over the sub-steps): along and across the wheel, N. */
  readonly fx = new Float64Array(WHEELS)
  readonly fy = new Float64Array(WHEELS)
  /** The last sub-step's tyre forces, with slip, per wheel. */
  readonly tyre: TyreForce[] = Array.from({ length: WHEELS }, newTyreForce)
  /** Springs, stops, dampers and bars this step (axle.ts). */
  readonly seats = newSeatForces()
  /** Contact points: what each moves with, and where it is on its body (see contactPoints.ts). The tyres' rings follow. */
  readonly pointBody: Uint8Array
  readonly pointAt: Float64Array
  readonly pointPart: Int16Array
  /** Each point's push from the ground and solids this step, N; and where it was (world), for pictures. */
  readonly pointLoad: Float64Array
  readonly pointWorld: Float64Array
  /** This step's push from the ground and from solids on the frame (with ballast), the axles and the beams, N. */
  readonly bodyForce = new Float64Array(3)
  solidForce = 0
  /** Deepest any body, axle or beam point was in the ground or a solid this step, m. */
  deepest = 0
  /** The same in the ground alone, and in solids alone (phase 7: the watchdog's fall is the ground's, as the car's), m. */
  deepestGround = 0
  deepestSolid = 0

  // ---- Working arrays ----
  readonly nPoints: number
  private slice: StateSlice | null = null
  private buffer: Float64Array<ArrayBufferLike> = new Float64Array(0)
  private readonly layout: StateLayout
  private readonly patch: Patch[] = Array.from({ length: WHEELS }, () => ({ x: 0, y: 0 }))
  private readonly slip: Slip[] = Array.from({ length: WHEELS }, () => ({ kappa: 0, tan: 0 }))
  private readonly sumFx = new Float64Array(WHEELS)
  private readonly sumFy = new Float64Array(WHEELS)
  private readonly subs = new Int32Array(WHEELS)
  private readonly solids: Solid[] = []
  /** Of each of `solids`: its footprint's circle (x, y, radius), its top, and 1 when it is a step (`nearStep`); not a wall's. */
  private solidsBox = new Float64Array(64)
  private solidsStep = new Uint8Array(64)
  private solidsFresh = false
  private readonly near: Solid[] = []
  /** Per solid in `near`: 1 when the tyres climb it as ground (no taller than `CHASSIS.tyreStep`), else 0. */
  private nearStep = new Uint8Array(64)
  /** How many of `near` are such steps (none: the tyres press on the ground alone). */
  private steps = 0
  private nearBox = new Float64Array(64)
  /** Per solid in `near` (phase 7, for cost): what `solidPush` is given, the solid itself or, for a wall, the stretch of it that
   *  can reach the truck (`wallView`), and that stretch's first segment (its ways out are numbered as the whole wall's). The
   *  far segments could never claim a point (each is tested against its reach first), so the result is the same, bit for bit;
   *  on the hill climb's barriers a step cost 1.4 ms with every ring point walking every segment. */
  private readonly nearUse: Solid[] = []
  private nearFrom = new Int32Array(64)
  /** For a wall in `near`: its stretch's box (x0, y0, x1, y1) grown by its reach in `solidPush`; a point outside it is never in. */
  private nearWall = new Float64Array(256)
  private readonly wallView: { shape: 'wall'; points: [number, number, number][]; height: number; thickness: number }[] = []
  /** The steps within the reach of the wheel being worked on (`contact`), and how many. */
  private nearSteps = new Int32Array(64)
  private nearStepsN = 0
  /**
   * The points in bundles, for the solids: which one each point is in (contact points, then a bundle a wheel for the tyres' rings);
   * what each bundle moves with, its middle (as `pointAt`) and the radius of the ball round its points, m. Beside the switchbacks
   * a hundred posts and stones stand within reach of the truck's middle, and each of its 2,985 points was held against each of
   * them every step: 1.9 ms a step, twice as long as the step itself lasts, so the physics fell behind and the game with it.
   * A bundle that cannot reach a solid takes all its points with it, and nothing else changes: the same points meet the same
   * solids in the same order, so the same truck, bit for bit.
   */
  private readonly bundleOf: Uint16Array
  private readonly bundleBody: Uint8Array
  private readonly bundleAt: Float64Array
  private readonly bundleSize: Float64Array
  /** Each bundle's middle in the world and its reach this step, and the solids (places in `near`) it can reach: in `nearOf`, from
   *  `nearFirst[b]` to `nearFirst[b + 1]`. */
  private readonly nearPlace: Float64Array
  private readonly nearFirst: Int32Array
  private nearOf = new Int32Array(1024)
  private nearSome = new Int32Array(64)
  /** Axle forces along the frame's up axis (N) and torques about their own centre (N·m), summed each step. */
  private readonly axleForce = new Float64Array(AXLES)
  private readonly axleTorque = new Float64Array(AXLES)
  /** Moment on the frame's rear half about the twist's axis this step, N·m. */
  private twistTorque = 0
  /** Frame force and torque about its centre of mass, world, summed each step. */
  private readonly F = new Float64Array(6)
  /** Each axle's centre and its roll's sine and cosine this step (truck frame). */
  private readonly axleY = new Float64Array(AXLES)
  private readonly sinRoll = new Float64Array(AXLES)
  private readonly cosRoll = new Float64Array(AXLES)
  /** Each wheel's centre (world) this step, its heading and axle (world, 3 each). */
  private readonly wheelCentre = new Float64Array(3 * WHEELS)
  private readonly wheelFwd = new Float64Array(3 * WHEELS)
  private readonly wheelAxle = new Float64Array(3 * WHEELS)
  private readonly wheelUp = new Float64Array(3 * WHEELS)
  // This step's contacts: the point, normal (world), depth (then normal force), offset from the centre of mass (world), velocity,
  // spring, damper, friction, rebound, inverse mass, friction (world) and its size; the point's body, its place on the axle
  // (x across, for the roll lever) and its share to axle 3 (a beam's).
  private readonly cIndex: Int32Array
  private readonly cBody: Uint8Array
  private readonly cN: Float64Array
  private readonly cDepth: Float64Array
  private readonly cR: Float64Array
  private readonly cV: Float64Array
  private readonly cK: Float64Array
  private readonly cC: Float64Array
  private readonly cMu: Float64Array
  private readonly cReb: Float64Array
  private readonly cInvM: Float64Array
  private readonly cF: Float64Array
  private readonly cFt: Float64Array
  private readonly cX: Float64Array
  private readonly cT: Float64Array
  /** The point being worked on (`placePoint`): body frame, relative velocity (body frame), world offset, position, velocity. */
  private readonly b = new Float64Array(3)
  private readonly bv = new Float64Array(3)
  private readonly wr = new Float64Array(3)
  private readonly wp = new Float64Array(3)
  private readonly wv = new Float64Array(3)
  /** A beam point's share to axle 3, set by `placePoint`. */
  private beamShare = 0
  private wx = 0
  private wy = 0
  private wz = 0
  /** Events since the caller last cleared them. */
  readonly events: { kind: 'bumpStop' | 'reboundStop' | 'rescue' | 'solid'; index: number }[] = []
  private readonly prevStop = new Int8Array(WHEELS)

  constructor(options: ChassisOptions = {}) {
    this.ballast = options.ballast ?? 0
    this.guards = options.guards ?? true
    // ---- Masses ----
    const empty = sprungProps(0, this.guards)
    const sp = sprungProps(this.ballast, this.guards)
    this.sprung = sp.mass
    this.cg.set(sp.cg)
    let M = sp.mass
    let Ix = sp.pitch, Iy = sp.yaw, Iz = sp.roll
    for (let a = 0; a < AXLES; a++) {
      const m = AXLE.mass[a]
      const dy = AXLE.y - sp.cg[1], dz = AXLE.z[a] - sp.cg[2]
      M += m
      Ix += m * (dy * dy + dz * dz)
      // An axle turning in yaw with the frame: its own inertia that way too (its mass is spread across, as about its roll).
      Iy += m * dz * dz + AXLE.rollInertia[a]
      Iz += m * dy * dy
    }
    this.mass = M
    // The rear half (frame twist): its parts behind the cut (each part's mass shared by its length either side), its centre and
    // its roll inertia about the sprung body's own roll line; the front half keeps the rest of the roll inertia, so a stiff joint
    // gives back the rigid frame's.
    {
      let m = 0, sx = 0, sy = 0, I = 0
      const cut = TWIST.cutZ
      for (const part of sprungParts(this.ballast, this.guards)) {
        const z0 = part.pos[2] - part.size[2] / 2, z1 = part.pos[2] + part.size[2] / 2
        const share = z1 <= cut ? 1 : z0 >= cut ? 0 : (cut - z0) / (z1 - z0)
        if (share <= 0) continue
        const pm = part.mass * share
        const dx = part.pos[0] - sp.cg[0], dy = part.pos[1] - sp.cg[1]
        m += pm; sx += pm * part.pos[0]; sy += pm * part.pos[1]
        I += pm * ((part.size[0] * part.size[0] + part.size[1] * part.size[1]) / 12 + dx * dx + dy * dy)
      }
      this.rearMass = m
      this.rearCg[0] = sx / m
      this.rearCg[1] = sy / m
      this.rearInertia = I
      const k = (SUSPENSION.frameTwist * 180) / Math.PI
      this.twistStiffness = TWIST.on ? k : 0
      this.twistDamping = 2 * TWIST.dampingRatio * Math.sqrt(k * I)
      if (TWIST.on) Iz -= I
    }
    this.inertia[0] = Ix
    this.inertia[1] = Iy
    this.inertia[2] = Iz
    this.frameInertia.set([sp.pitch, sp.yaw, sp.roll])
    // ---- Preloads: the springs at rest carry the empty sprung body (spec 2.1's loads). The front axles share their pair's
    // load equally, the bogie's beams pivot in the middle; sideways, as its centre sits. With ballast the springs deflect.
    const W = empty.mass * G
    const zf = (AXLE_Z[0] + AXLE_Z[1]) / 2, zb = GEOMETRY.bogieZ
    const rear = (W * (empty.cg[2] - zf)) / (zb - zf)
    const front = W - rear
    const xf = empty.cg[0] / AXLE.seatX[0], xr = empty.cg[0] / AXLE.seatX[2]
    for (let a = 0; a < 2; a++) {
      this.preload[2 * a] = (front / 4) * (1 + xf)
      this.preload[2 * a + 1] = (front / 4) * (1 - xf)
    }
    this.trunnionPreload[0] = (rear / 2) * (1 + xr)
    this.trunnionPreload[1] = (rear / 2) * (1 - xr)
    for (let a = 0; a < AXLES; a++) {
      const seat = a < 2 ? this.preload[2 * a] + this.preload[2 * a + 1] : this.trunnionPreload[0] / 2 + this.trunnionPreload[1] / 2
      this.restY[a] = TYRE.radius - (seat + AXLE.mass[a] * G) / 2 / TYRE.stiffness
    }
    // With ballast: its weight shared as the springs and tyres in series share it with the frame pitching (tests/bench/handCalc.ts
    // does the same), and each spring's deflection under its share. Leaf friction would otherwise hold a laden truck wherever it
    // was set down: 2.6 % off on axle 2 when it started from the front pair sharing equally.
    for (let i = 0; i < WHEELS; i++) {
      const a = i >> 1
      this.staticLoad[i] = (a < 2 ? this.preload[i] : this.trunnionPreload[i & 1] / 2) + (AXLE.mass[a] * G) / 2
    }
    const b = ballastPart(this.ballast)
    if (b) {
      const share = ballastSplit(b.mass * G, b.pos[2])
      for (let a = 0; a < 2; a++) this.restHeave[a] = share[a] / 2 / SUSPENSION.frontSpring
      const d = rearDeflection(share[2] / 2)
      this.restHeave[2] = d
      this.restHeave[3] = d
      for (let i = 0; i < WHEELS; i++) this.staticLoad[i] += (i < 4 ? share[i >> 1] : share[2] / 2) / 2
    }
    // ---- Points: the drawn parts' (with the ballast's block when fitted, its height for the setting), then the rings ----
    const bodies = CONTACT_BODIES as readonly string[]
    const full = ballastPart(2)
    const set = ballastPart(this.ballast)
    const bed = GEOMETRY.frameTop + BALLAST.bed
    const block = CONTACT_PARTS.indexOf('BallastBlock')
    let n = 0
    const fitted = (body: string) => (body === 'ballast' ? !!set : body !== 'guards' || this.guards)
    for (let b = 0; b < bodies.length; b++) if (fitted(bodies[b])) n += CONTACT_POINTS[b].length / 3
    this.nPoints = n
    const total = n + RING_N
    this.pointBody = new Uint8Array(total)
    this.pointAt = new Float64Array(3 * total)
    this.pointPart = new Int16Array(total).fill(-1)
    let k = 0
    for (let b = 0; b < bodies.length; b++) {
      const name = bodies[b]
      if (!fitted(name)) continue
      const body = name === 'frame' || name === 'guards' ? Body.Frame : name === 'beamL' ? Body.BeamL : name === 'beamR' ? Body.BeamR : name === 'ballast' ? Body.Ballast : Body.Axle1 + Number(name.slice(4)) - 1
      const pts = CONTACT_POINTS[b], parts = CONTACT_PART_OF[b]
      for (let j = 0; j < pts.length / 3; j++, k++) {
        this.pointBody[k] = body === Body.Frame && TWIST.on && pts[3 * j + 2] < TWIST.cutZ ? Body.FrameRear : body
        let y = pts[3 * j + 1]
        if (body === Body.Ballast && parts[j] === block && full && set) y = bed + ((y - bed) * set.size[1]) / full.size[1]
        this.pointAt[3 * k] = pts[3 * j]
        this.pointAt[3 * k + 1] = y
        this.pointAt[3 * k + 2] = pts[3 * j + 2]
        this.pointPart[k] = parts[j]
      }
    }
    for (let r = 0; r < RING_N; r++, k++) this.pointBody[k] = Body.Ring
    const bundles = bundled(this.pointBody, this.pointAt, n)
    this.bundleOf = bundles.of
    this.bundleBody = bundles.body
    this.bundleAt = bundles.at
    this.bundleSize = bundles.size
    this.nearPlace = new Float64Array(4 * bundles.body.length)
    this.nearFirst = new Int32Array(bundles.body.length + 1)
    this.pointLoad = new Float64Array(total)
    this.pointWorld = new Float64Array(3 * total)
    const most = total * 2
    this.cIndex = new Int32Array(most)
    this.cBody = new Uint8Array(most)
    this.cN = new Float64Array(3 * most)
    this.cDepth = new Float64Array(most)
    this.cR = new Float64Array(3 * most)
    this.cV = new Float64Array(3 * most)
    this.cK = new Float64Array(most)
    this.cC = new Float64Array(most)
    this.cMu = new Float64Array(most)
    this.cReb = new Float64Array(most)
    this.cInvM = new Float64Array(most)
    this.cF = new Float64Array(3 * most)
    this.cFt = new Float64Array(most)
    this.cX = new Float64Array(most)
    this.cT = new Float64Array(most)
    // ---- State ----
    this.layout = options.layout ?? new StateLayout()
    this.reserve(this.layout)
    if (!options.layout) this.bind(this.layout.allocate())
  }

  /** The state's size: see the views above. */
  private stateSize() {
    const n = this.nPoints, all = n + RING_N
    return 3 + 3 + 4 + 3 + 4 * AXLES + 6 + 2 + 2 * WHEELS + 4 * WHEELS + n * 6 + all * 5 + SCALARS.length
  }

  private reserve(layout: StateLayout) {
    this.slice = layout.reserve('chassis', this.stateSize())
  }

  /** Takes the views into the truck's state buffer (once it is allocated), and sets the truck at rest at the origin. */
  bind(buffer: Float64Array) {
    if (!this.slice) throw new Error('chassis: no state slice')
    this.buffer = buffer
    const s = this.layout.view(buffer, this.slice)
    let o = 0
    const take = (len: number) => s.subarray(o, (o += len))
    this.pos = take(3); this.vel = take(3); this.q = take(4); this.omega = take(3)
    this.heave = take(AXLES); this.heaveRate = take(AXLES); this.roll = take(AXLES); this.rollRate = take(AXLES)
    this.give = take(6)
    this.twist = take(2)
    this.wheelSpeed = take(WHEELS); this.spin = take(WHEELS)
    this.patchState = take(2 * WHEELS); this.slipState = take(2 * WHEELS)
    const n = this.nPoints, all = n + RING_N
    this.nextLook = take(n); this.touchKind = take(n); this.stuckAt = take(n); this.stick = take(3 * n)
    this.faceKey = take(2 * all); this.faceStep = take(all); this.faceWhich = take(all); this.faceDepth = take(all)
    this.scalars = take(SCALARS.length)
    this.q[0] = 1
    this.stuckAt.fill(-2)
    this.faceStep.fill(-2)
    quatToMat(this.R, this.q)
    this.solidsFresh = false
  }

  /** After the state buffer has been copied in from elsewhere (a replay, a worker): what is worked out from it, again. */
  restored() {
    quatToMat(this.R, this.q)
    this.solidsFresh = false
    this.readAxles()
  }

  /** A copy of the chassis's state (its slice of the buffer), for a picture or a test; `restore` puts one back. Allocates. */
  snapshot(): Float64Array {
    return this.layout.view(this.buffer, this.slice!).slice()
  }
  restore(state: Float64Array) {
    this.layout.view(this.buffer, this.slice!).set(state)
    this.restored()
  }

  get rescues() { return this.scalars[3] }
  get resets() { return this.scalars[4] }
  /** The handwheel, turns from the middle (positive to the left). */
  get handwheel() { return this.scalars[0] }

  // -------------------------------------------------------------------------------------------------------------------
  // Placing the truck
  // -------------------------------------------------------------------------------------------------------------------

  /** Speed along the frame's heading, m/s; heading (radians from +X towards +Y); the frame's tilt from upright, radians. */
  get forwardSpeed() {
    const R = this.R
    return this.vel[0] * R[2] + this.vel[1] * R[5] + this.vel[2] * R[8]
  }
  get heading() {
    return Math.atan2(this.R[5], this.R[2])
  }
  get tilt() {
    return Math.acos(Math.max(-1, Math.min(1, this.R[7])))
  }

  /** A point of the truck frame (at rest, frame-mounted) in the world. */
  toWorld(x: number, y: number, z: number, out: Float64Array | number[]) {
    const R = this.R
    const bx = x - this.cg[0], by = y - this.cg[1], bz = z - this.cg[2]
    out[0] = this.pos[0] + R[0] * bx + R[1] * by + R[2] * bz
    out[1] = this.pos[1] + R[3] * bx + R[4] * by + R[5] * bz
    out[2] = this.pos[2] + R[6] * bx + R[7] * by + R[8] * bz
    return out
  }

  /**
   * Puts the truck at rest at (x, y) facing `heading`, each wheel on the ground with its static deflection: the frame pitched and
   * rolled to the plane that fits the eight wheels best, each axle's heave and roll making up the rest. Then raised until no
   * point of it is in the ground.
   */
  reset(ground: Ground, x: number, y: number, heading: number) {
    this.scalars[4]++
    this.vel.fill(0); this.omega.fill(0)
    this.heaveRate.fill(0); this.rollRate.fill(0)
    this.give.fill(0)
    this.twist.fill(0)
    this.wheelSpeed.fill(0)
    this.patchState.fill(0); this.slipState.fill(0)
    this.nextLook.fill(0); this.touchKind.fill(0); this.stuckAt.fill(-2); this.stick.fill(0)
    this.faceStep.fill(-2)
    this.scalars[5] = 0; this.scalars[6] = 0; this.scalars[7] = 0
    const c = Math.cos(heading), s = Math.sin(heading)
    // Where each wheel's centre should be: the ground under it (the truck level) plus the tyre's radius less its static deflection.
    const want = new Float64Array(WHEELS)
    let sz = 0, szz = 0, sx = 0, sxx = 0, sw = 0, swz = 0, swx = 0
    for (let i = 0; i < WHEELS; i++) {
      const lx = sideOf(i) * AXLE.wheelX, lz = AXLE.z[i >> 1]
      want[i] = ground.height(x + c * lz - s * lx, y + s * lz + c * lx) + TYRE.radius - this.staticLoad[i] / TYRE.stiffness
      // Where that puts the truck's origin (on the ground under the frame's middle), its springs at rest.
      const o = want[i] - this.restY[i >> 1] - this.restHeave[i >> 1]
      sz += lz; szz += lz * lz; sx += lx; sxx += lx * lx; sw += o; swz += o * lz; swx += o * lx
    }
    // The plane w = A + B·z + C·x by least squares (the wheels are symmetric across, so x and z separate).
    const n = WHEELS
    const B = (swz - (sw * sz) / n) / (szz - (sz * sz) / n)
    const C = (swx - (sw * sx) / n) / (sxx - (sx * sx) / n)
    const A = (sw - B * sz - C * sx) / n
    poseQuaternion(this.q, heading, Math.atan(B), Math.atan(C))
    quatToMat(this.R, this.q)
    const R = this.R
    // The truck's origin at (x, y, A).
    const bx = -this.cg[0], by = -this.cg[1], bz = -this.cg[2]
    this.pos[0] = x - (R[0] * bx + R[1] * by + R[2] * bz)
    this.pos[1] = y - (R[3] * bx + R[4] * by + R[5] * bz)
    this.pos[2] = A - (R[6] * bx + R[7] * by + R[8] * bz)
    // Each axle: what is left over, along the frame's up axis.
    for (let a = 0; a < AXLES; a++) {
      const e = new Float64Array(2)
      for (let side = 0; side < 2; side++) {
        const i = 2 * a + side
        const p = this.toWorld(sideOf(i) * AXLE.wheelX, this.restY[a] + this.restHeave[a], AXLE.z[a], [0, 0, 0])
        e[side] = (want[i] - p[2]) / Math.max(0.2, R[7])
      }
      this.heave[a] = this.restHeave[a] + (e[0] + e[1]) / 2
      this.roll[a] = Math.asin(Math.max(-0.5, Math.min(0.5, (e[0] - e[1]) / (2 * AXLE.wheelX))))
    }
    this.readAxles()
    this.liftClear(ground)
    this.solidsFresh = false
  }

  /** Raises the truck until no point of its body, axles or beams is in the ground. */
  private liftClear(ground: Ground) {
    this.prepareAxles()
    let into = 0
    for (let k = 0; k < this.nPoints; k++) {
      this.placePoint(k)
      into = Math.max(into, ground.height(this.wp[0], this.wp[1]) - this.wp[2])
    }
    if (into > 0) this.pos[2] += into + 0.005
  }

  /** Turns the frame to `heading`, `pitch` (nose up) and `roll` (left side up), radians, keeping its place: for tests. */
  pose(heading: number, pitch = 0, roll = 0) {
    poseQuaternion(this.q, heading, pitch, roll)
    quatToMat(this.R, this.q)
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Steering
  // -------------------------------------------------------------------------------------------------------------------

  /** Moves the handwheel towards `want` (−1 full right to 1 full left) by one step of h, at most `rate` turns a second, and sets
   *  the wheels' angles. */
  steer(h: number, want: number, rate?: number) {
    this.scalars[0] = moveHandwheel(this.scalars[0], want, h, rate)
    this.turnRadius = wheelAngles(this.scalars[0] / LOCK_TURNS, this.steerAngle)
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Tyres
  // -------------------------------------------------------------------------------------------------------------------

  private readAxles() {
    for (let a = 0; a < AXLES; a++) {
      this.axles.heave[a] = this.heave[a]
      this.axles.roll[a] = this.roll[a]
      this.axles.pitch[a] = 0
    }
  }

  /** Each axle's centre height and its roll's sine and cosine; the frame's angular velocity in the world. */
  private prepareAxles() {
    for (let a = 0; a < AXLES; a++) {
      this.axleY[a] = this.restY[a] + this.heave[a]
      this.sinRoll[a] = Math.sin(this.roll[a])
      this.cosRoll[a] = Math.cos(this.roll[a])
    }
    const R = this.R, o = this.omega
    this.wx = R[0] * o[0] + R[1] * o[1] + R[2] * o[2]
    this.wy = R[3] * o[0] + R[4] * o[1] + R[5] * o[2]
    this.wz = R[6] * o[0] + R[7] * o[1] + R[8] * o[2]
  }

  /**
   * Point k of the body (truck frame `b`), its velocity against the frame (`bv`, truck frame), its offset from the centre of
   * mass (`wr`, world), place (`wp`) and velocity (`wv`) in the world. For a beam's point, its share to axle 3 in `beamShare`.
   * Call `prepareAxles` first.
   */
  private placePoint(k: number) {
    const at = this.pointAt
    this.placeOn(this.pointBody[k], at[3 * k], at[3 * k + 1], at[3 * k + 2])
  }

  /** The same for a point of `body` at (x, y, z) on it (as `pointAt`). */
  private placeOn(body: number, x: number, y: number, z: number) {
    let vx = 0, vy = 0
    if (body >= Body.Axle1 && body <= Body.Axle4) {
      const a = body - 1
      const c = this.cosRoll[a], s = this.sinRoll[a]
      const ax = c * x - s * y, ay = s * x + c * y
      x = ax; y = this.axleY[a] + ay; z += AXLE.z[a]
      vx = -this.rollRate[a] * ay
      vy = this.heaveRate[a] + this.rollRate[a] * ax
    } else if (body === Body.BeamL || body === Body.BeamR) {
      // Along the beam, the seats' travel shared by where the point is between them (the axles' roll is against the front half,
      // so this is the beam's place against it too).
      z += GEOMETRY.bogieZ
      let t = (z - AXLE.z[3]) / (AXLE.z[2] - AXLE.z[3])
      t = t < 0 ? 0 : t > 1 ? 1 : t
      this.beamShare = t
      const s3 = this.heave[2] + x * this.sinRoll[2], s4 = this.heave[3] + x * this.sinRoll[3]
      y += CHASSIS.trunnionY + t * s3 + (1 - t) * s4
      vy = t * (this.heaveRate[2] + x * this.rollRate[2] * this.cosRoll[2]) + (1 - t) * (this.heaveRate[3] + x * this.rollRate[3] * this.cosRoll[3])
    } else if (body === Body.FrameRear || body === Body.Ballast) {
      // The rear half, turned by the twist about the rails' middle.
      const psi = this.twist[0]
      if (psi !== 0) {
        const c = Math.cos(psi), s = Math.sin(psi), ry = y - TWIST.axisY
        const ax = c * x - s * ry, ay = s * x + c * ry
        x = ax; y = TWIST.axisY + ay
        vx = -this.twist[1] * ay
        vy = this.twist[1] * ax
      }
    }
    this.b[0] = x; this.b[1] = y; this.b[2] = z
    this.bv[0] = vx; this.bv[1] = vy; this.bv[2] = 0
    this.world(x, y, z, vx, vy)
  }

  /** World offset, place and velocity of the truck-frame point (x, y, z) moving at (vx, vy, 0) against the frame. */
  private world(x: number, y: number, z: number, vx: number, vy: number) {
    const R = this.R
    const bx = x - this.cg[0], by = y - this.cg[1], bz = z - this.cg[2]
    const rx = R[0] * bx + R[1] * by + R[2] * bz
    const ry = R[3] * bx + R[4] * by + R[5] * bz
    const rz = R[6] * bx + R[7] * by + R[8] * bz
    this.wr[0] = rx; this.wr[1] = ry; this.wr[2] = rz
    this.wp[0] = this.pos[0] + rx; this.wp[1] = this.pos[1] + ry; this.wp[2] = this.pos[2] + rz
    this.wv[0] = this.vel[0] + this.wy * rz - this.wz * ry + R[0] * vx + R[1] * vy
    this.wv[1] = this.vel[1] + this.wz * rx - this.wx * rz + R[3] * vx + R[4] * vy
    this.wv[2] = this.vel[2] + this.wx * ry - this.wy * rx + R[6] * vx + R[7] * vy
  }

  /**
   * Finds where every tyre meets the ground (aster-a1 vehicle.ts `contact`, the same pressing of the patch): deflection, load,
   * the contact frame and the patch's velocity in it. Once per body step, before the tyres' forces. Body points, axles, beams and
   * solids are met in `integrate`, as the car's are.
   */
  contact(ground: Ground) {
    const R = this.R
    const r = TYRE.radius
    this.prepareAxles()
    for (let i = 0; i < WHEELS; i++) {
      const a = i >> 1
      const cr = this.cosRoll[a], sr = this.sinRoll[a]
      const xw = sideOf(i) * AXLE.wheelX
      // The wheel's centre (truck frame), and its own up, heading and axle: rolled with the axle, turned by the steering.
      const bx = cr * xw, by = this.axleY[a] + sr * xw, bz = AXLE.z[a]
      this.world(bx, by, bz, -this.rollRate[a] * sr * xw, this.heaveRate[a] + this.rollRate[a] * cr * xw)
      const cx = this.wp[0], cy = this.wp[1], cz = this.wp[2]
      const o = 3 * i
      this.wheelCentre[o] = cx; this.wheelCentre[o + 1] = cy; this.wheelCentre[o + 2] = cz
      const sd = Math.sin(this.steerAngle[i]), cd = Math.cos(this.steerAngle[i])
      // Truck frame: across the axle (cos φ, sin φ, 0), its up (−sin φ, cos φ, 0), forward (0, 0, 1).
      const ubx = -sr, uby = cr
      const fbx = sd * cr, fby = sd * sr, fbz = cd
      const abx = cd * cr, aby = cd * sr, abz = -sd
      const ux = R[0] * ubx + R[1] * uby, uy = R[3] * ubx + R[4] * uby, uz = R[6] * ubx + R[7] * uby
      const fx = R[0] * fbx + R[1] * fby + R[2] * fbz, fy = R[3] * fbx + R[4] * fby + R[5] * fbz, fz = R[6] * fbx + R[7] * fby + R[8] * fbz
      const ax = R[0] * abx + R[1] * aby + R[2] * abz, ay = R[3] * abx + R[4] * aby + R[5] * abz, az = R[6] * abx + R[7] * aby + R[8] * abz
      this.wheelFwd[o] = fx; this.wheelFwd[o + 1] = fy; this.wheelFwd[o + 2] = fz
      this.wheelAxle[o] = ax; this.wheelAxle[o + 1] = ay; this.wheelAxle[o + 2] = az
      this.wheelUp[o] = ux; this.wheelUp[o + 1] = uy; this.wheelUp[o + 2] = uz
      // The wheel centre's velocity (its axle's motion included).
      const wcx = this.wv[0], wcy = this.wv[1], wcz = this.wv[2]

      let slope = 0
      let pressed = 0
      const standing = uz > 0.1
      if (standing) {
        this.stepsBy(cx, cy)
        for (let j = 0; j < ANGLES; j++) {
          const dx = SIN[j] * fx - COS[j] * ux
          const dy = SIN[j] * fy - COS[j] * uy
          const dz = SIN[j] * fz - COS[j] * uz
          const lean = (SIN[j] * uz + COS[j] * fz) / Math.max(0.2, -dz)
          let weight = 0
          let right = 0, left = 0
          for (let k = 0; k < LINES; k++) {
            const w = ACROSS[k]
            const gx = cx + r * dx + w * ax, gy = cy + r * dy + w * ay
            const e = this.tyreGround(ground, gx, gy) - (cz + w * az + r * dz)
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
      if (!standing || !press(groundP, groundQ)) {
        this.deflection[i] = 0
        this.load[i] = 0
        this.contactPoint[o] = cx - r * ux
        this.contactPoint[o + 1] = cy - r * uy
        this.contactPoint[o + 2] = cz - r * uz
        this.normal[o] = 0; this.normal[o + 1] = 0; this.normal[o + 2] = 1
        this.along[o] = fx; this.along[o + 1] = fy; this.along[o + 2] = fz
        this.across[o] = ax; this.across[o + 1] = ay; this.across[o + 2] = az
        this.vx[i] = 0
        this.vy[i] = 0
        continue
      }
      const depth = Pressed.deflection
      const nf = Pressed.forward, nu = Pressed.up, off = Pressed.across
      slope = pressed > 0 ? Math.max(-0.3, Math.min(0.3, slope / pressed)) : 0
      let nx = nu * ux + nf * fx - slope * ax
      let ny = nu * uy + nf * fy - slope * ay
      let nz = nu * uz + nf * fz - slope * az
      const nl = length3(nx, ny, nz)
      nx /= nl; ny /= nl; nz /= nl
      const px = cx - (r - depth) * nx + off * ax
      const py = cy - (r - depth) * ny + off * ay
      const pz = cz - (r - depth) * nz + off * az
      // The patch's velocity: the wheel centre's, and the frame's and axle's turning between there and the patch.
      const qx = px - cx, qy = py - cy, qz = pz - cz
      const rr = this.rollRate[a]
      // The axle's roll rate about the frame's Z, in the world.
      const ox = this.wx + rr * R[2], oy = this.wy + rr * R[5], oz = this.wz + rr * R[8]
      const vpx = wcx + oy * qz - oz * qy
      const vpy = wcy + oz * qx - ox * qz
      const vpz = wcz + ox * qy - oy * qx
      const fn = fx * nx + fy * ny + fz * nz
      let ex = fx - fn * nx, ey = fy - fn * ny, ez = fz - fn * nz
      const el = length3(ex, ey, ez)
      ex /= el; ey /= el; ez /= el
      const lx = ny * ez - nz * ey, ly = nz * ex - nx * ez, lz = nx * ey - ny * ex
      const closing = -(vpx * nx + vpy * ny + vpz * nz)
      this.deflection[i] = depth
      this.load[i] = Math.max(0, (TYRE.stiffness * depth + TYRE.damping * closing * Math.min(1, depth / 0.005)) * Pressed.share)
      this.contactPoint[o] = px; this.contactPoint[o + 1] = py; this.contactPoint[o + 2] = pz
      this.normal[o] = nx; this.normal[o + 1] = ny; this.normal[o + 2] = nz
      this.along[o] = ex; this.along[o + 1] = ey; this.along[o + 2] = ez
      this.across[o] = lx; this.across[o + 1] = ly; this.across[o + 2] = lz
      this.vx[i] = vpx * ex + vpy * ey + vpz * ez
      this.vy[i] = vpx * lx + vpy * ly + vpz * lz
      this.surface[i] = ground.surface(px, py)
      this.grip[i] = isLoose(this.surface[i]) ? patchyGrip(px, py) : 1
    }
  }

  tyreTorque(i: number, omega: number, h: number, loads: WheelLoads) {
    const p = this.patch[i], s = this.slip[i]
    p.x = this.patchState[2 * i]; p.y = this.patchState[2 * i + 1]
    s.kappa = this.slipState[2 * i]; s.tan = this.slipState[2 * i + 1]
    const t = truckTyreForces(this.tyre[i], this.load[i], this.vx[i], this.vy[i], omega, this.surface[i], p, h, s, this.grip[i])
    this.patchState[2 * i] = p.x; this.patchState[2 * i + 1] = p.y
    this.slipState[2 * i] = s.kappa; this.slipState[2 * i + 1] = s.tan
    this.sumFx[i] += t.fx
    this.sumFy[i] += t.fy
    this.subs[i]++
    const r = TRUCK_TYRE.radius
    loads.torque[i] = -r * t.fx
    loads.stiff[i] = r * t.dfx
  }

  rollingCapacity(i: number) {
    const load = this.load[i]
    return rollingCoefficient(this.surface[i], load, slideShare(this.vx[i], this.vy[i], this.wheelSpeed[i])) * load * TRUCK_TYRE.radius
  }

  // -------------------------------------------------------------------------------------------------------------------
  // The body step
  // -------------------------------------------------------------------------------------------------------------------

  /** Adds force (gx, gy, gz), world, at world offset (rx, ry, rz) from the centre of mass to the frame. */
  private onFrame(gx: number, gy: number, gz: number, rx: number, ry: number, rz: number) {
    const F = this.F
    F[0] += gx; F[1] += gy; F[2] += gz
    F[3] += ry * gz - rz * gy; F[4] += rz * gx - rx * gz; F[5] += rx * gy - ry * gx
  }

  /**
   * Adds force (gx, gy, gz), world, at world offset r from the centre of mass, to a point of `body` at `x` across its axle (truck
   * frame; for a beam's point, `share` of it to axle 3; for a tyre ring's, `share` is its axle): its part along the frame's up axis to the axle (its heave, and its roll
   * by x), the rest to the frame; all of it to the frame for the frame's and the ballast's points.
   */
  private onBody(body: number, x: number, share: number, gx: number, gy: number, gz: number, rx: number, ry: number, rz: number) {
    if (body === Body.Frame) {
      this.onFrame(gx, gy, gz, rx, ry, rz)
      return
    }
    if (onRear(body)) {
      // To the frame, less its moment about the twist's axis, which twists the rear half (`share`: the point's height).
      this.onFrame(gx, gy, gz, rx, ry, rz)
      if (this.twistStiffness > 0) {
        const R = this.R
        const fbx = R[0] * gx + R[3] * gy + R[6] * gz, fby = R[1] * gx + R[4] * gy + R[7] * gz
        this.rearTorque(x * fby - (share - TWIST.axisY) * fbx)
      }
      return
    }
    const R = this.R
    const ux = R[1], uy = R[4], uz = R[7]
    const gu = gx * ux + gy * uy + gz * uz
    this.onFrame(gx - gu * ux, gy - gu * uy, gz - gu * uz, rx, ry, rz)
    if (body === Body.BeamL || body === Body.BeamR) {
      this.axleForce[2] += share * gu; this.axleTorque[2] += share * x * gu
      this.axleForce[3] += (1 - share) * gu; this.axleTorque[3] += (1 - share) * x * gu
    } else {
      const a = body === Body.Ring ? share : body - 1
      this.axleForce[a] += gu
      this.axleTorque[a] += x * gu
    }
  }

  integrate(h: number, ground: Ground, driveline: DrivelineOutput, external: ExternalLoad | null) {
    const R = this.R
    const M = this.mass, Ms = this.sprung
    const ux = R[1], uy = R[4], uz = R[7]
    const sc = this.scalars
    sc[1]++
    this.prepareAxles()
    const F = this.F
    F.fill(0)
    F[2] = -Ms * G
    this.axleForce.fill(0)
    this.axleTorque.fill(0)
    const gu = -G * uz
    const state: AxleState = this
    // ---- Springs, stops, dampers, bars ----
    const seats = this.seats
    if (CHASSIS.frontRocker.on) frontPair(state, this.preload, this.give, h, seats)
    else {
      frontAxle(0, state, this.preload, this.give, h, seats)
      frontAxle(1, state, this.preload, this.give, h, seats)
    }
    this.twistTorque = 0
    bogie(state, this.trunnionPreload, this.give, h, seats, this.twist[0], this.twist[1])
    for (let i = 0; i < WHEELS; i++) {
      const a = i >> 1
      const sg = sideOf(i)
      const xs = sg * AXLE.seatX[a]
      let f = seats.seat[i]
      this.seatOn(a, xs, f)
      if (a < 2) {
        f = seats.damper[i]
        this.seatOn(a, sg * AXLE.damperX, f)
      }
    }
    for (let a = 0; a < 2; a++) {
      this.axleTorque[a] += seats.bar[a]
      // The frame takes the bar's torque back, about its own Z.
      F[3] -= seats.bar[a] * R[2]; F[4] -= seats.bar[a] * R[5]; F[5] -= seats.bar[a] * R[8]
    }
    // ---- The driveline's reactions: on each housing about the truck's Z, on the frame from its engine and gearbox ----
    for (let a = 0; a < AXLES; a++) this.axleTorque[a] += driveline.housingRoll[a]
    const er = driveline.engineReaction
    F[3] += er * R[2]; F[4] += er * R[5]; F[5] += er * R[8]
    // ---- Tyres: the load and the in-plane forces at the patch; up to the axle (with its lever across), the rest to the frame ----
    for (let i = 0; i < WHEELS; i++) {
      const n = this.subs[i]
      this.fx[i] = n > 0 ? this.sumFx[i] / n : 0
      this.fy[i] = n > 0 ? this.sumFy[i] / n : 0
      this.sumFx[i] = 0; this.sumFy[i] = 0; this.subs[i] = 0
      const o = 3 * i
      const load = this.load[i]
      if (load <= 0 && this.fx[i] === 0 && this.fy[i] === 0) continue
      const tx = load * this.normal[o] + this.fx[i] * this.along[o] + this.fy[i] * this.across[o]
      const ty = load * this.normal[o + 1] + this.fx[i] * this.along[o + 1] + this.fy[i] * this.across[o + 1]
      const tz = load * this.normal[o + 2] + this.fx[i] * this.along[o + 2] + this.fy[i] * this.across[o + 2]
      const rx = this.contactPoint[o] - this.pos[0], ry = this.contactPoint[o + 1] - this.pos[1], rz = this.contactPoint[o + 2] - this.pos[2]
      // Across the axle: the patch's place in the truck frame.
      const xb = R[0] * rx + R[3] * ry + R[6] * rz + this.cg[0]
      this.onBody(Body.Axle1 + (i >> 1), xb, 0, tx, ty, tz, rx, ry, rz)
    }
    // ---- Each axle's weight: along up its own, across it the frame carries it ----
    for (let a = 0; a < AXLES; a++) {
      const m = AXLE.mass[a]
      this.axleForce[a] += m * gu
      const bx = -this.cg[0], by = this.axleY[a] - this.cg[1], bz = AXLE.z[a] - this.cg[2]
      const rx = R[0] * bx + R[1] * by + R[2] * bz, ry = R[3] * bx + R[4] * by + R[5] * bz, rz = R[6] * bx + R[7] * by + R[8] * bz
      this.onFrame(-m * gu * ux, -m * gu * uy, -m * G - m * gu * uz, rx, ry, rz)
    }
    // ---- Air drag at the centre of mass ----
    const drag = 0.5 * AERO.density * AERO.cda * length3(this.vel[0], this.vel[1], this.vel[2])
    F[0] -= drag * this.vel[0]; F[1] -= drag * this.vel[1]; F[2] -= drag * this.vel[2]
    // ---- An outside load (a trailer later; a test's pull), truck frame ----
    if (external) {
      const p = external.point, f = external.force, m = external.moment
      const bx = p[0] - this.cg[0], by = p[1] - this.cg[1], bz = p[2] - this.cg[2]
      const rx = R[0] * bx + R[1] * by + R[2] * bz, ry = R[3] * bx + R[4] * by + R[5] * bz, rz = R[6] * bx + R[7] * by + R[8] * bz
      this.onFrame(R[0] * f[0] + R[1] * f[1] + R[2] * f[2], R[3] * f[0] + R[4] * f[1] + R[5] * f[2], R[6] * f[0] + R[7] * f[1] + R[8] * f[2], rx, ry, rz)
      F[3] += R[0] * m[0] + R[1] * m[1] + R[2] * m[2]
      F[4] += R[3] * m[0] + R[4] * m[1] + R[5] * m[2]
      F[5] += R[6] * m[0] + R[7] * m[1] + R[8] * m[2]
    }
    this.masses()
    // ---- Body, axle and beam points on the ground, every point on solids, all by one rule (CONTACT) ----
    const nc = this.findContacts(ground, h)
    if (nc > 0) this.contactForces(nc, h)

    // ---- The frame ----
    const o0 = this.omega[0], o1 = this.omega[1], o2 = this.omega[2]
    const v0 = this.vel[0], v1 = this.vel[1], v2 = this.vel[2]
    const fb0 = R[0] * F[0] + R[3] * F[1] + R[6] * F[2]
    const fb1 = R[1] * F[0] + R[4] * F[1] + R[7] * F[2]
    const fb2 = R[2] * F[0] + R[5] * F[1] + R[8] * F[2]
    const tb0 = R[0] * F[3] + R[3] * F[4] + R[6] * F[5]
    const tb1 = R[1] * F[3] + R[4] * F[4] + R[7] * F[5]
    const tb2 = R[2] * F[3] + R[5] * F[4] + R[8] * F[5]
    // ---- The whole truck, solved together ----
    // The axles go with the frame across its up axis, but their mass is off its centre, and so is the rear half's from the twist's
    // axis. So a push turns the frame and twists it, and turning and twisting push back: one symmetric set of masses (`masses`),
    // with the pull of what goes round with a turning frame (`spinning`). Without either, a hard landing or a fast tumble makes
    // energy from nothing (task 13 phase 12: a truck that fell on its side was thrown up again, and one spinning in the air at
    // 8 rad/s gained enough in half a second to lift it 3 m).
    const n = this.now, m = this.rearMass, X = this.inverse
    const spun = this.spinning(o0, o1, o2)
    const fx = fb0 + spun[0], fy = fb1 + spun[1], fz = fb2 + spun[2]
    const g0 = -G * R[6], g1 = -G * R[7], g2 = -G * R[8]
    // Each turn's moment, with its share of the pushes: pitch, yaw, roll (every moment on the truck: what twists the rear half was
    // taken from the frame's), and on the twist the forces on the rear half, its weight, and the joint's spring and damper.
    const T = this.twistStiffness > 0 ? this.twistTorque : 0
    const joint = this.twistStiffness * this.twist[0] + this.twistDamping * this.twist[1]
    const t0 = tb0 + spun[3] + n.ry * g2 - (n.sy * fz) / M
    const t1 = tb1 + spun[4] - n.sx * g2 - (n.sz * fx) / M + (n.sx * fz) / M
    const t2 = tb2 + T + spun[5] + n.sx * g1 - n.ry * g0 + (n.sy * fx) / M - (n.sx * fy) / Ms
    const t3 = this.twistStiffness > 0 ? T + spun[6] + m * (n.ex * g1 - n.ey * g0) - joint + (m * n.ey * fx) / M - (m * n.ex * fy) / Ms : 0
    const alphaPitch = X[0] * t0 + X[1] * t1 + X[2] * t2 + X[3] * t3
    const alphaYaw = X[4] * t0 + X[5] * t1 + X[6] * t2 + X[7] * t3
    const alphaRoll = X[8] * t0 + X[9] * t1 + X[10] * t2 + X[11] * t3
    const psiAccel = X[12] * t0 + X[13] * t1 + X[14] * t2 + X[15] * t3
    const ab0 = (fx - n.sz * alphaYaw + n.sy * alphaRoll + m * n.ey * psiAccel) / M
    const ab1 = (fy - n.sx * alphaRoll - m * n.ex * psiAccel) / Ms
    const ab2 = (fz - n.sy * alphaPitch + n.sx * alphaYaw) / M
    this.vel[0] += h * (R[0] * ab0 + R[1] * ab1 + R[2] * ab2)
    this.vel[1] += h * (R[3] * ab0 + R[4] * ab1 + R[5] * ab2)
    this.vel[2] += h * (R[6] * ab0 + R[7] * ab1 + R[8] * ab2)
    this.pos[0] += h * this.vel[0]
    this.pos[1] += h * this.vel[1]
    this.pos[2] += h * this.vel[2]
    this.omega[0] += h * alphaPitch
    this.omega[1] += h * alphaYaw
    this.omega[2] += h * alphaRoll
    mulAxisAngleSmall(this.q, this.omega[0] * h, this.omega[1] * h, this.omega[2] * h)
    quatToMat(this.R, this.q)
    // ---- The rear half's twist, against the front half ----
    if (this.twistStiffness > 0) {
      this.twist[1] += h * psiAccel
      this.twist[0] += h * this.twist[1]
    }
    // ---- The axles, against the frame ----
    let jolt = 0
    for (let a = 0; a < AXLES; a++) {
      const was = this.heaveRate[a]
      this.heaveRate[a] += h * (this.axleForce[a] / AXLE.mass[a] - ab1 + alphaPitch * (AXLE.z[a] - this.cg[2]) - this.axlePull[a])
      this.heave[a] += h * this.heaveRate[a]
      this.rollRate[a] += h * (this.axleTorque[a] / AXLE.rollInertia[a] - alphaRoll)
      this.roll[a] += h * this.rollRate[a]
      jolt += Math.abs(this.heaveRate[a] - was)
    }
    // A jolt (a landing, a knock): the points left alone because they seemed far from the ground look again at once.
    const dv = Math.abs(this.vel[0] - v0) + Math.abs(this.vel[1] - v1) + Math.abs(this.vel[2] - v2)
    const dw = Math.abs(this.omega[0] - o0) + Math.abs(this.omega[1] - o1) + Math.abs(this.omega[2] - o2)
    // Braced (`BRACED`), they need not until the jolts since then add up to what they allowed for.
    const shake = dv + 2.5 * dw + 0.25 * jolt
    sc[7] += shake
    if (shake > CONTACT.jolt && (sc[1] >= sc[6] || sc[7] > BRACED - 1)) {
      this.nextLook.fill(0)
      sc[6] = sc[1] + BRACED_FOR
      sc[7] = 0
    }
    for (let i = 0; i < WHEELS; i++) this.spin[i] += this.wheelSpeed[i] * h
    this.readAxles()
    for (let i = 0; i < WHEELS; i++) {
      const s = seats.atStop[i]
      if (s === 1 && this.prevStop[i] !== 1) this.events.push({ kind: 'bumpStop', index: i })
      if (s === -1 && this.prevStop[i] !== -1) this.events.push({ kind: 'reboundStop', index: i })
      this.prevStop[i] = s
    }
  }

  /**
   * The masses as the axles and the rear half stand now: their first moments and inertias about the sprung centre (`now`), and the
   * inverse of pitch's, yaw's, roll's and twist's masses together, with what a push takes of them already in (`inverse`).
   */
  private masses() {
    const n = this.now, M = this.mass, Ms = this.sprung, m = this.rearMass
    // The axles: the frame carries them sideways and lengthways, so in pitch by their height, in yaw by their place along it, in roll
    // by their height. Up and down they go on their own springs (`integrate`), and give the frame no inertia.
    let sy = 0, sz = 0, yy = 0, zz = 0, yz = 0
    for (let a = 0; a < AXLES; a++) {
      const am = AXLE.mass[a], y = this.axleY[a] - this.cg[1], z = AXLE.z[a] - this.cg[2]
      sy += am * y; sz += am * z; yy += am * y * y; zz += am * z * z + AXLE.rollInertia[a]; yz += am * y * z
    }
    const I = this.frameInertia
    const on = this.twistStiffness > 0
    const ex0 = this.rearCg[0], ey0 = this.rearCg[1] - TWIST.axisY
    const x0 = ex0 - this.cg[0], y0 = this.rearCg[1] - this.cg[1]
    const c = on ? Math.cos(this.twist[0]) : 1, s = on ? Math.sin(this.twist[0]) : 0
    const ex = n.ex = c * ex0 - s * ey0, ey = n.ey = s * ex0 + c * ey0
    const rx = n.rx = ex - this.cg[0], rz = n.rz = TWIST.axisY + ey - this.cg[1]
    const own = n.own = this.rearInertia - m * (x0 * x0 + y0 * y0)
    n.sx = m * (rx - x0); n.ry = m * (rz - y0); n.sy = sy + n.ry; n.sz = sz
    n.xx = I[0] + m * (rz * rz - y0 * y0)
    n.yy = I[1] + m * (rx * rx - x0 * x0)
    n.zz = I[2] + (on ? m * (rx * rx + rz * rz - x0 * x0 - y0 * y0) : 0)
    n.xy = -m * (rx * rz - x0 * y0)
    n.pp = own + m * (ex * ex + ey * ey)
    n.zp = own + m * (rx * ex + rz * ey)
    // Less what sideways, up and lengthways take: x moves with −sz·yaw + sy·roll + m·ey·twist, y with −sx·roll − m·ex·twist, z with
    // −sy·pitch + sx·yaw.
    const a00 = n.xx + yy - (n.sy * n.sy) / M, a01 = n.xy + (n.sy * n.sx) / M
    const a11 = n.yy + zz - (sz * sz + n.sx * n.sx) / M, a12 = -yz + (sz * n.sy) / M, a13 = on ? (sz * m * ey) / M : 0
    const a22 = n.zz + yy - (n.sy * n.sy) / M - (n.sx * n.sx) / Ms, a23 = on ? n.zp - (n.sy * m * ey) / M - (n.sx * m * ex) / Ms : 0
    const a33 = on ? n.pp - m * m * ((ey * ey) / M + (ex * ex) / Ms) : 1
    // By elimination from the twist up (a symmetric positive matrix).
    const l0 = a01 / a00
    const d1 = a11 - l0 * a01
    const l1 = a12 / d1, k1 = a13 / d1
    const d2 = a22 - l1 * a12, e23 = a23 - l1 * a13
    const l2 = e23 / d2
    const d3 = a33 - k1 * a13 - l2 * e23
    const X = this.inverse
    for (let j = 0; j < 4; j++) {
      const b0 = j === 0 ? 1 : 0
      const b1 = (j === 1 ? 1 : 0) - l0 * b0
      const b2 = (j === 2 ? 1 : 0) - l1 * b1
      const b3 = (j === 3 ? 1 : 0) - k1 * b1 - l2 * b2
      const q3 = b3 / d3
      const q2 = b2 / d2 - l2 * q3
      const q1 = b1 / d1 - l1 * q2 - k1 * q3
      X[j] = b0 / a00 - l0 * q1; X[4 + j] = q1; X[8 + j] = q2; X[12 + j] = on ? q3 : 0
    }
  }

  /**
   * The pull of the masses off the centre of a turning frame, carried round by it: the axles (with their own travel along its up
   * axis) and the rear half as it twists. On the frame (force, then moment, truck frame), on the twist, and on each axle's travel
   * (`axlePull`, m/s²). A few hundred newtons in a hard bend; in a tumble, meganewtons.
   */
  private spinning(o0: number, o1: number, o2: number) {
    const out = this.spun, n = this.now
    const w2 = o0 * o0 + o1 * o1 + o2 * o2
    // The sprung body, which is off its first centre only by the rear half's twist: ω × (ω × s), and ω × (inertia · ω).
    const dr = o0 * n.sx + o1 * n.ry
    let fx = n.sx * w2 - o0 * dr, fy = n.ry * w2 - o1 * dr, fz = -o2 * dr
    const l0 = n.xx * o0 + n.xy * o1, l1 = n.xy * o0 + n.yy * o1, l2 = n.zz * o2
    let t0 = o2 * l1 - o1 * l2, t1 = o0 * l2 - o2 * l0, t2 = o1 * l0 - o0 * l1, tp = 0
    for (let a = 0; a < AXLES; a++) {
      // Each axle, going round and travelling along a turning axis (2 ω × u); up and down on its own.
      const m = AXLE.mass[a], ry = this.axleY[a] - this.cg[1], rz = AXLE.z[a] - this.cg[2], u = this.heaveRate[a]
      const d = o1 * ry + o2 * rz
      const cx = -m * (o0 * d - 2 * o2 * u), cz = -m * (o2 * d - rz * w2 + 2 * o0 * u)
      this.axlePull[a] = o1 * d - ry * w2
      fx += cx; fz += cz
      t0 += ry * cz; t1 += rz * cx; t2 -= ry * cx
    }
    if (this.twistStiffness > 0) {
      const m = this.rearMass, p = this.twist[1], k = m * p * (2 * o2 + p)
      const gx = k * n.ex, gy = k * n.ey, gz = -2 * m * p * (o0 * n.ex + o1 * n.ey)
      fx += gx; fy += gy; fz += gz
      t0 += n.rz * gz - o1 * n.own * p; t1 += o0 * n.own * p - n.rx * gz; t2 += n.rx * gy - n.rz * gx
      const q = o0 * n.rx + o1 * n.rz
      tp = -m * (n.ex * (o1 * q - n.rz * w2) - n.ey * (o0 * q - n.rx * w2))
    }
    out[0] = fx; out[1] = fy; out[2] = fz; out[3] = t0; out[4] = t1; out[5] = t2; out[6] = tp
    return out
  }

  /** The truck's motion and height, J, without its wheels' spin: the frame, the rear half's roll and twist, the axles' own motion,
   *  and what they share. Not what springs and tyres hold (watchdog.ts). */
  energy() {
    this.prepareAxles()
    this.masses()
    const R = this.R, v = this.vel, o = this.omega, n = this.now, m = this.rearMass
    const vx = R[0] * v[0] + R[3] * v[1] + R[6] * v[2], vy = R[1] * v[0] + R[4] * v[1] + R[7] * v[2], vz = R[2] * v[0] + R[5] * v[1] + R[8] * v[2]
    const [o0, o1, o2] = o
    let e = 0.5 * this.sprung * (vx * vx + vy * vy + vz * vz) + this.sprung * G * this.pos[2] + G * (n.sx * R[6] + n.ry * R[7])
    e += 0.5 * (n.xx * o0 * o0 + n.yy * o1 * o1 + n.zz * o2 * o2) + n.xy * o0 * o1 - o2 * n.ry * vx + o2 * n.sx * vy + (o0 * n.ry - o1 * n.sx) * vz
    for (let a = 0; a < AXLES; a++) {
      const y = this.axleY[a] - this.cg[1], z = AXLE.z[a] - this.cg[2], roll = o2 + this.rollRate[a]
      const ax = vx + o1 * z - o2 * y, ay = vy + this.heaveRate[a] - o0 * z, az = vz + o0 * y
      e += AXLE.mass[a] * (0.5 * (ax * ax + ay * ay + az * az) + G * (this.pos[2] + y * R[7] + z * R[8]))
      e += 0.5 * AXLE.rollInertia[a] * (roll * roll + o1 * o1)
    }
    if (this.twistStiffness <= 0) return e
    const p = this.twist[1]
    return e + n.zp * o[2] * p + 0.5 * n.pp * p * p + m * p * (n.ex * vy - n.ey * vx)
  }

  /** A moment τ (N·m about the frame's Z) on the rear half about the twist's axis, taken from the frame. */
  private rearTorque(t: number) {
    const R = this.R, F = this.F
    this.twistTorque += t
    F[3] -= t * R[2]; F[4] -= t * R[5]; F[5] -= t * R[8]
  }

  /** A seat's (or a damper's) force f at x across axle a: down on the axle, up on the frame at the seat (the bogie's on the
   *  rear half, its moment about the twist's axis twisting it). */
  private seatOn(a: number, x: number, f: number) {
    this.axleForce[a] -= f
    this.axleTorque[a] -= x * this.cosRoll[a] * f
    if (a >= 2 && this.twistStiffness > 0) this.rearTorque(x * f)
    const R = this.R
    const bx = x - this.cg[0], by = this.axleY[a] - this.cg[1], bz = AXLE.z[a] - this.cg[2]
    const rx = R[0] * bx + R[1] * by + R[2] * bz, ry = R[3] * bx + R[4] * by + R[5] * bz, rz = R[6] * bx + R[7] * by + R[8] * bz
    this.onFrame(f * R[1], f * R[4], f * R[7], rx, ry, rz)
  }

  /** Where contact point k is now (world), for pictures and tests. */
  pointPlace(k: number, out: Float64Array | number[]) {
    this.prepareAxles()
    this.placePoint(k)
    out[0] = this.wp[0]; out[1] = this.wp[1]; out[2] = this.wp[2]
    return out
  }

  /** Where wheel i's centre is now (world), and its axle's direction, after `contact`. */
  wheelPlace(i: number, out: Float64Array | number[]) {
    out[0] = this.wheelCentre[3 * i]; out[1] = this.wheelCentre[3 * i + 1]; out[2] = this.wheelCentre[3 * i + 2]
    return out
  }

  /** The tyre ring's point j of wheel i (world, into `wp`, `wr`, `wv`): round the sidewall's outer edge, at the tyre's radius. */
  private placeRing(i: number, j: number) {
    const o = 3 * i
    const side = j >= RING ? 1 : -1
    const t = ((j % RING) * 2 * Math.PI) / RING
    const c = Math.cos(t) * TYRE.radius, s = Math.sin(t) * TYRE.radius, w = (side * TYRE.width) / 2
    const px = this.wheelCentre[o] + c * this.wheelFwd[o] + s * this.wheelUp[o] + w * this.wheelAxle[o]
    const py = this.wheelCentre[o + 1] + c * this.wheelFwd[o + 1] + s * this.wheelUp[o + 1] + w * this.wheelAxle[o + 1]
    const pz = this.wheelCentre[o + 2] + c * this.wheelFwd[o + 2] + s * this.wheelUp[o + 2] + w * this.wheelAxle[o + 2]
    const rx = px - this.pos[0], ry = py - this.pos[1], rz = pz - this.pos[2]
    this.wr[0] = rx; this.wr[1] = ry; this.wr[2] = rz
    this.wp[0] = px; this.wp[1] = py; this.wp[2] = pz
    // Moving with the frame and the axle's heave (the wheel's spin is the tyre's business, not a solid's).
    const R = this.R, a = i >> 1
    const hr = this.heaveRate[a]
    this.wv[0] = this.vel[0] + this.wy * rz - this.wz * ry + R[1] * hr
    this.wv[1] = this.vel[1] + this.wz * rx - this.wx * rz + R[4] * hr
    this.wv[2] = this.vel[2] + this.wx * ry - this.wy * rx + R[7] * hr
    // Its lever across the axle, truck frame.
    this.b[0] = R[0] * rx + R[3] * ry + R[6] * rz + this.cg[0]
  }

  /**
   * Where the truck touches this step: every body, axle and beam point the ground could have reached (the rest are left alone,
   * `lookAgain`), and every point (the tyres' rings too) inside a solid. Fills the contact arrays and returns how many; −1 when one
   * was deeper than `CONTACT.net`, after the safety net moved the truck out instead.
   */
  private findContacts(ground: Ground, h: number): number {
    const sc = this.scalars
    const step = sc[1]
    SOLID.sideZ = 0
    const most = this.cDepth.length
    const spB = CHASSIS.contact.body, spA = CHASSIS.contact.axle, spS = CHASSIS.contact.solid
    let n = 0
    let worst = -1
    let worstDepth = CONTACT.net
    let deepest = 0, deepGround = 0, deepSolid = 0
    this.pointLoad.fill(0)
    const nextLook = this.nextLook, points = this.nPoints
    const spare = step < sc[6] ? BRACED : 1
    for (let k = 0; k < points; k++) {
      if (nextLook[k] > step) continue
      this.placePoint(k)
      const px = this.wp[0], py = this.wp[1], pz = this.wp[2]
      const wo = 3 * k
      this.pointWorld[wo] = px; this.pointWorld[wo + 1] = py; this.pointWorld[wo + 2] = pz
      const hp = ground.height(px, py)
      const pen = hp - pz
      const vx = this.wv[0], vy = this.wv[1], vz = this.wv[2]
      if (pen > 0) {
        groundTouch(ground, px, py, pz, hp, this.pos[0], this.pos[1], this.touchKind[k])
        this.touchKind[k] = touch[4]
        nextLook[k] = step + 1
        if (n < most) {
          const body = this.pointBody[k]
          const sp = onFrameBody(body) ? spB : spA
          this.cIndex[n] = k
          this.cBody[n] = body
          this.cX[n] = this.b[0]
          this.cT[n] = onRear(body) ? this.b[1] : this.beamShare
          this.cN[3 * n] = touch[0]; this.cN[3 * n + 1] = touch[1]; this.cN[3 * n + 2] = touch[2]
          this.cDepth[n] = touch[3]
          this.cR[3 * n] = this.wr[0]; this.cR[3 * n + 1] = this.wr[1]; this.cR[3 * n + 2] = this.wr[2]
          this.cV[3 * n] = vx; this.cV[3 * n + 1] = vy; this.cV[3 * n + 2] = vz
          this.cK[n] = sp.stiffness; this.cC[n] = sp.damping; this.cMu[n] = sp.friction; this.cReb[n] = sp.rebound
          if (touch[3] > deepest) deepest = touch[3]
          if (touch[3] > deepGround) deepGround = touch[3]
          if (touch[3] > worstDepth) { worstDepth = touch[3]; worst = n }
          n++
        }
      } else {
        nextLook[k] = step + lookAgain(ground, px, py, pz, hp, vx, vy, vz, h, spare)
        this.touchKind[k] = 0
      }
    }
    // Solids: looked up round the truck every SOLIDS_EVERY steps, then those each point could reach.
    this.solidForce = 0
    if (!this.solidsFresh || step - sc[2] >= SOLIDS_EVERY) {
      this.lookUpSolids(ground)
      sc[2] = step
      this.solidsFresh = true
    }
    const near = this.solidsBy()
    if (near.length && this.reaching()) {
      const all = points + RING_N
      const first = this.nearFirst, of = this.nearOf, bundleOf = this.bundleOf
      for (let k = 0; k < all; k++) {
        const start = first[bundleOf[k]], end = first[bundleOf[k] + 1]
        if (start === end) continue
        const ring = k >= points
        if (ring) this.placeRing((k - this.nPoints) >> 4, (k - this.nPoints) & 15)
        else this.placePoint(k)
        const px = this.wp[0], py = this.wp[1], pz = this.wp[2]
        for (let j = start; j < end; j++) {
          if (n >= most) break
          const s = of[j]
          const solid = near[s]
          // Its footprint's circle: most points are far from most solids.
          const bo = 4 * s
          if (length2(px - this.nearBox[bo], py - this.nearBox[bo + 1]) > this.nearBox[bo + 2] || pz > this.nearBox[bo + 3]) continue
          // A wall: outside its stretch's box no segment can claim the point.
          if (this.nearBox[bo + 2] === Infinity && (px < this.nearWall[bo] || py < this.nearWall[bo + 1] || px > this.nearWall[bo + 2] || py > this.nearWall[bo + 3])) continue
          const kx = this.nearBox[bo], ky = this.nearBox[bo + 1]
          const from = this.nearFrom[s]
          if (this.faceStep[k] === step - 1 && this.faceKey[2 * k] === kx && this.faceKey[2 * k + 1] === ky) {
            SOLID.way = this.faceWhich[k]
            SOLID.was = this.faceDepth[k]
            // A wall's segment way, as numbered in the stretch given (one before it is none of the stretch's).
            if (SOLID.way >= 16) SOLID.way = SOLID.way - from >= 16 ? SOLID.way - from : -1
          }
          const inside = solidPush(this.nearUse[s], px, py, pz, this.pos[0], this.pos[1])
          if (inside && push[7] >= 16) push[7] += from
          const kept = SOLID.way
          SOLID.way = -1
          SOLID.was = 0
          if (!inside) continue
          if (push[6] >= 0) {
            // A wall of boxes: the nearer side may lead into the next box (aster-a1 vehicle.ts `findContacts`).
            const ox = push[0], oy = push[1], od = push[2], ax = push[4], ay = push[5], ad = push[6], f = push[7], af = push[8]
            const still = kept >= 0
            if ((still || (ad < CONTACT.net / 2 && this.inOther(solid, px + ox * (od + 0.02), py + oy * (od + 0.02), pz))) && !this.inOther(solid, px + ax * (ad + 0.02), py + ay * (ad + 0.02), pz)) {
              push[0] = ax; push[1] = ay; push[2] = ad; push[7] = af
            } else {
              push[0] = ox; push[1] = oy; push[2] = od; push[7] = f
            }
            push[3] = 0
          }
          this.faceKey[2 * k] = kx; this.faceKey[2 * k + 1] = ky
          this.faceStep[k] = step; this.faceWhich[k] = push[7]; this.faceDepth[k] = push[2]
          const body = ring ? Body.Ring : this.pointBody[k]
          this.cIndex[n] = -1 - k
          this.cBody[n] = body
          // A ring point is its wheel's axle's.
          this.cX[n] = this.b[0]
          this.cT[n] = ring ? (k - this.nPoints) >> 5 : onRear(body) ? this.b[1] : this.beamShare
          this.cN[3 * n] = push[0]; this.cN[3 * n + 1] = push[1]; this.cN[3 * n + 2] = push[3]
          this.cDepth[n] = push[2]
          this.cR[3 * n] = this.wr[0]; this.cR[3 * n + 1] = this.wr[1]; this.cR[3 * n + 2] = this.wr[2]
          this.cV[3 * n] = this.wv[0]; this.cV[3 * n + 1] = this.wv[1]; this.cV[3 * n + 2] = this.wv[2]
          this.cK[n] = spS.stiffness; this.cC[n] = spS.damping; this.cMu[n] = spS.friction; this.cReb[n] = spS.rebound
          if (push[2] > deepest) deepest = push[2]
          if (push[2] > deepSolid) deepSolid = push[2]
          if (push[2] > worstDepth) { worstDepth = push[2]; worst = n }
          n++
        }
      }
    }
    this.deepest = deepest
    this.deepestGround = deepGround
    this.deepestSolid = deepSolid
    if (worst >= 0) {
      this.rescue(worst)
      return -1
    }
    return n
  }

  /**
   * Which of `near` each bundle's points could be in this step: into `nearOf`, in `near`'s order, `nearFirst` saying where each
   * bundle's start. False when none can be in any. A ring's bundle is given no steps: the tyres climb those (in `contact`), so
   * their rings meet only what is taller.
   */
  private reaching(): boolean {
    const at = this.bundleAt, body = this.bundleBody, size = this.bundleSize, place = this.nearPlace, all = body.length
    const R = this.R, x0 = this.pos[0], y0 = this.pos[1]
    // The truck's outline on the ground, along its heading and across it: from the bundles, so nothing of it is outside.
    const el = length2(R[2], R[5])
    const ex = el > 1e-6 ? R[2] / el : 1, ey = el > 1e-6 ? R[5] / el : 0
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity, low = Infinity
    for (let b = 0; b < all; b++) {
      const o = 4 * b, on = body[b]
      let r = size[b] + SLACK
      if (on === Body.Ring) {
        const w = 3 * (b - (all - WHEELS))
        place[o] = this.wheelCentre[w]; place[o + 1] = this.wheelCentre[w + 1]; place[o + 2] = this.wheelCentre[w + 2]
      } else {
        const x = at[3 * b]
        // A beam's points go up and down by the seats' travel at both its ends, so its bundle stretches with them.
        if (on === Body.BeamL || on === Body.BeamR) {
          const s2 = this.sinRoll[2], s3 = this.sinRoll[3]
          r += r * (Math.max(Math.abs(s2), Math.abs(s3)) + (Math.abs(this.heave[2] - this.heave[3]) + (Math.abs(x) + r) * Math.abs(s2 - s3)) / (AXLE.z[2] - AXLE.z[3]))
        }
        this.placeOn(on, x, at[3 * b + 1], at[3 * b + 2])
        place[o] = this.wp[0]; place[o + 1] = this.wp[1]; place[o + 2] = this.wp[2]
      }
      place[o + 3] = r
      const dx = place[o] - x0, dy = place[o + 1] - y0
      const a = dx * ex + dy * ey, c = dy * ex - dx * ey
      if (a - r < a0) a0 = a - r
      if (a + r > a1) a1 = a + r
      if (c - r < b0) b0 = c - r
      if (c + r > b1) b1 = c + r
      if (place[o + 2] - r < low) low = place[o + 2] - r
    }
    // Those the outline reaches at all: beside a road, mostly none.
    const box = this.nearBox, count = this.near.length
    if (this.nearSome.length < count) this.nearSome = new Int32Array(2 * count)
    const some = this.nearSome
    let m = 0
    for (let s = 0; s < count; s++) {
      const o = 4 * s, r = box[o + 2]
      // (A wall's radius and top are infinite: its box is looked at below.)
      if (r !== Infinity) {
        const dx = box[o] - x0, dy = box[o + 1] - y0
        const a = dx * ex + dy * ey, c = dy * ex - dx * ey
        if (a + r < a0 || a - r > a1 || c + r < b0 || c - r > b1 || low > box[o + 3]) continue
      }
      some[m++] = s
    }
    if (m === 0) return false
    if (this.nearOf.length < m * all) this.nearOf = new Int32Array(2 * m * all)
    const of = this.nearOf, first = this.nearFirst
    let n = 0
    for (let b = 0; b < all; b++) {
      first[b] = n
      const o = 4 * b, x = place[o], y = place[o + 1], z = place[o + 2], r = place[o + 3], ring = body[b] === Body.Ring
      for (let i = 0; i < m; i++) {
        const s = some[i], w = 4 * s
        if (ring && this.nearStep[s]) continue
        if (box[w + 2] === Infinity) {
          if (x + r < this.nearWall[w] || y + r < this.nearWall[w + 1] || x - r > this.nearWall[w + 2] || y - r > this.nearWall[w + 3]) continue
        } else if (length2(x - box[w], y - box[w + 1]) > box[w + 2] + r || z - r > box[w + 3]) continue
        of[n++] = s
      }
    }
    first[all] = n
    return n > 0
  }

  /** The steps within the reach of the wheel whose centre is at (x, y), into `nearSteps` for `tyreGround`. */
  private stepsBy(x: number, y: number) {
    this.nearStepsN = 0
    if (this.steps === 0) return
    const count = this.near.length, box = this.nearBox
    if (this.nearSteps.length < count) this.nearSteps = new Int32Array(2 * count)
    for (let s = 0; s < count; s++) {
      if (!this.nearStep[s] || length2(x - box[4 * s], y - box[4 * s + 1]) > box[4 * s + 2] + PATCH_REACH) continue
      this.nearSteps[this.nearStepsN++] = s
    }
  }

  /** The ground the tyres press on at (x, y): the ground, or the top of a step standing on it (`stepsBy`, for this wheel). */
  private tyreGround(ground: Ground, x: number, y: number): number {
    let h = ground.height(x, y)
    for (let j = 0; j < this.nearStepsN; j++) {
      const s = this.nearSteps[j], o = 4 * s
      if (length2(x - this.nearBox[o], y - this.nearBox[o + 1]) > this.nearBox[o + 2]) continue
      const t = stepTop(this.near[s], x, y)
      if (t > h) h = t
    }
    return h
  }

  /** Whether (x, y, z) is inside one of this step's solids other than `not`. Overwrites `push`. */
  private inOther(not: Solid, x: number, y: number, z: number): boolean {
    for (const s of this.near) if (s !== not && solidPush(s, x, y, z, this.pos[0], this.pos[1])) return true
    return false
  }

  /** Looks up the solids round the truck, into `solids` (a copy: the ground's own list is used again by whoever asks next), with
   *  what `solidsBy` needs of each: none of it changes while they stand. */
  private lookUpSolids(ground: Ground) {
    const solids = this.solids
    const found = ground.solidsNear(this.pos[0], this.pos[1], SOLIDS_REACH)
    const count = solids.length = found.length
    if (this.solidsBox.length < 4 * count) this.solidsBox = new Float64Array(8 * count)
    if (this.solidsStep.length < count) this.solidsStep = new Uint8Array(2 * count)
    const box = this.solidsBox
    for (let i = 0; i < count; i++) {
      const s = solids[i] = found[i], o = 4 * i
      this.solidsStep[i] = 0
      if (s.shape === 'wall') continue
      if (s.shape === 'cylinder') { box[o] = s.x; box[o + 1] = s.y; box[o + 2] = s.radius; box[o + 3] = s.z1 }
      else if (s.shape === 'hull') { box[o] = s.x; box[o + 1] = s.y; box[o + 2] = s.r; box[o + 3] = s.z1 }
      else if (s.shape === 'ellipsoid') { box[o] = s.centre[0]; box[o + 1] = s.centre[1]; box[o + 2] = Math.max(s.radii[0], s.radii[1]); box[o + 3] = s.centre[2] + s.radii[2] }
      else { box[o] = s.centre[0]; box[o + 1] = s.centre[1]; box[o + 2] = 0.5 * Math.hypot(s.size[0], s.size[1]); box[o + 3] = s.centre[2] + s.size[2] / 2 }
      // A stump, stone or block no taller than the step stands to the tyres as ground to climb (the body and axles still meet it).
      this.solidsStep[i] = box[o + 3] - ground.height(box[o], box[o + 1]) < CHASSIS.tyreStep ? 1 : 0
    }
  }

  /** Of `solids`, those that could reach the truck (no point of it is more than 5 m from its centre of mass), into `near`, with
   *  each one's footprint circle (x, y, radius + 5 cm) and top in `nearBox`. */
  private solidsBy(): Solid[] {
    const solids = this.solids
    const near = this.near
    near.length = 0
    this.nearUse.length = 0
    this.steps = 0
    let box = this.nearBox
    if (box.length < 4 * solids.length) box = this.nearBox = new Float64Array(4 * solids.length * 2)
    if (this.nearStep.length < solids.length) this.nearStep = new Uint8Array(solids.length * 2)
    if (this.nearFrom.length < solids.length) this.nearFrom = new Int32Array(solids.length * 2)
    if (this.nearWall.length < 4 * solids.length) this.nearWall = new Float64Array(8 * solids.length)
    const cx = this.pos[0], cy = this.pos[1], at = this.solidsBox
    for (let k = 0; k < solids.length; k++) {
      const s = solids[k]
      if (s.shape === 'wall') {
        // A wall: the circle round its points.
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
        for (const p of s.points) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]) }
        const x = (x0 + x1) / 2, y = (y0 + y1) / 2, r = 0.5 * Math.hypot(x1 - x0, y1 - y0) + s.thickness
        // The way-keeping key is the wall's first point, as the car's.
        if (length2(x - cx, y - cy) > r + 5.2) continue
        // The segments that can reach the truck: within its 5.2 m and the wall's own reach in `solidPush`.
        const reach = 5.2 + s.thickness + 1.5
        let i0 = -1, i1 = -1
        for (let i = 0; i + 1 < s.points.length; i++) {
          const p0 = s.points[i], p1 = s.points[i + 1]
          if ((cx < p0[0] - reach && cx < p1[0] - reach) || (cx > p0[0] + reach && cx > p1[0] + reach)) continue
          if ((cy < p0[1] - reach && cy < p1[1] - reach) || (cy > p0[1] + reach && cy > p1[1] + reach)) continue
          if (i0 < 0) i0 = i
          i1 = i
        }
        if (i0 < 0) continue
        const slot = near.length
        const view = this.wallView[slot] ?? (this.wallView[slot] = { shape: 'wall', points: [], height: 0, thickness: 0 })
        view.points.length = 0
        const wr = s.thickness + 1.5, wo = 4 * near.length
        let wx0 = Infinity, wy0 = Infinity, wx1 = -Infinity, wy1 = -Infinity
        for (let i = i0; i <= i1 + 1; i++) {
          const q = s.points[i]
          view.points.push(q)
          if (q[0] < wx0) wx0 = q[0]
          if (q[0] > wx1) wx1 = q[0]
          if (q[1] < wy0) wy0 = q[1]
          if (q[1] > wy1) wy1 = q[1]
        }
        this.nearWall[wo] = wx0 - wr; this.nearWall[wo + 1] = wy0 - wr; this.nearWall[wo + 2] = wx1 + wr; this.nearWall[wo + 3] = wy1 + wr
        view.height = s.height
        view.thickness = s.thickness
        const o = 4 * slot
        this.nearStep[slot] = 0
        this.nearFrom[slot] = i0
        near.push(s)
        this.nearUse.push(view)
        box[o] = s.points[0][0]; box[o + 1] = s.points[0][1]; box[o + 2] = Infinity; box[o + 3] = Infinity
        continue
      }
      const x = at[4 * k], y = at[4 * k + 1], r = at[4 * k + 2]
      if (length2(x - cx, y - cy) > r + 5.2) continue
      const o = 4 * near.length
      const step = this.solidsStep[k]
      this.nearStep[near.length] = step
      this.nearFrom[near.length] = 0
      this.steps += step
      near.push(s)
      this.nearUse.push(s)
      box[o] = x; box[o + 1] = y; box[o + 2] = r + 0.05; box[o + 3] = at[4 * k + 3] + 0.05
    }
    return near
  }

  /** The part of `contactInvMass` in turning and twisting: a push of (px, py, pz) (truck frame), its moments about the sprung centre
   *  and `twist` about the twist's axis on the rear half. */
  private turnInvMass(px: number, py: number, pz: number, pitch: number, yaw: number, roll: number, twist: number) {
    const n = this.now, X = this.inverse, M = this.mass, Ms = this.sprung, m = this.rearMass, t = this.turn
    t[0] = pitch - (n.sy * pz) / M
    t[1] = yaw - (n.sz * px) / M + (n.sx * pz) / M
    t[2] = roll + (n.sy * px) / M - (n.sx * py) / Ms
    t[3] = this.twistStiffness > 0 ? twist + (m * n.ey * px) / M - (m * n.ex * py) / Ms : 0
    let sum = 0
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) sum += t[i] * X[4 * i + j] * t[j]
    return sum
  }

  /** The inverse effective mass of contact c along the unit direction (dx, dy, dz), world, 1/kg (see `onBody`). */
  private contactInvMass(c: number, dx: number, dy: number, dz: number) {
    const R = this.R
    const rx = this.cR[3 * c], ry = this.cR[3 * c + 1], rz = this.cR[3 * c + 2]
    const body = this.cBody[c]
    const du = R[1] * dx + R[4] * dy + R[7] * dz
    const dbx = R[0] * dx + R[3] * dy + R[6] * dz, dbz = R[2] * dx + R[5] * dy + R[8] * dz
    // On the frame, the whole push; on an axle, what is across the frame's up axis (along it the axle takes it, or, for a beam's
    // point, both rear axles by its share).
    const whole = onFrameBody(body)
    const px = whole ? dx : dx - du * R[1], py = whole ? dy : dy - du * R[4], pz = whole ? dz : dz - du * R[7]
    const ux = ry * pz - rz * py, uy = rz * px - rx * pz, uz = rx * py - ry * px
    const b0 = R[0] * ux + R[3] * uy + R[6] * uz, b1 = R[1] * ux + R[4] * uy + R[7] * uz, b2 = R[2] * ux + R[5] * uy + R[8] * uz
    const twist = onRear(body) ? this.cX[c] * du - (this.cT[c] - TWIST.axisY) * dbx : 0
    const frame = (1 - du * du) / this.mass + this.turnInvMass(dbx, whole ? du : 0, dbz, b0, b1, b2, twist)
    if (whole) return frame + (du * du) / this.sprung
    const x = this.cX[c]
    let axle: number
    if (body === Body.BeamL || body === Body.BeamR) {
      const t = this.cT[c]
      axle = t * t * (1 / AXLE.mass[2] + (x * x) / AXLE.rollInertia[2]) + (1 - t) * (1 - t) * (1 / AXLE.mass[3] + (x * x) / AXLE.rollInertia[3])
    } else {
      const a = body === Body.Ring ? this.cT[c] : body - 1
      axle = 1 / AXLE.mass[a] + (x * x) / AXLE.rollInertia[a]
    }
    return frame + du * du * axle
  }

  /**
   * The forces of this step's `n` contacts, all together (CONTACT; aster-a1 vehicle.ts `contactForces`, the same rule), onto the
   * frame and the axles. Each body point's load into `pointLoad`, the solids' into `solidForce`.
   */
  private contactForces(n: number, h: number) {
    const cN = this.cN, cR = this.cR, cV = this.cV
    const step = this.scalars[1]
    let sumC = 0, sumK = 0
    for (let c = 0; c < n; c++) {
      const inv = this.contactInvMass(c, cN[3 * c], cN[3 * c + 1], cN[3 * c + 2])
      this.cInvM[c] = inv
      sumC += this.cC[c] * inv
      sumK += this.cK[c] * inv
    }
    const scaleC = h * sumC > CONTACT.damping ? CONTACT.damping / (h * sumC) : 1
    const scaleK = h * h * sumK > CONTACT.stiffness ? CONTACT.stiffness / (h * h * sumK) : 1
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
      const out = (CONTACT.pushOut - vn) / (h * this.cInvM[c] * n)
      if (spring > out) spring = out > 0 ? out : 0
      const fn = Math.max(0, spring - this.cC[c] * scaleC * vn)
      this.cDepth[c] = fn
      const tx = vx - vn * nx, ty = vy - vn * ny, tz = vz - vn * nz
      let ux = tx / CONTACT.slide, uy = ty / CONTACT.slide, uz = tz / CONTACT.slide
      const idx = this.cIndex[c]
      const st = this.stick, j = 3 * idx
      if (idx >= 0) {
        if (this.stuckAt[idx] === step - 1) {
          st[j] += tx * h; st[j + 1] += ty * h; st[j + 2] += tz * h
          const sn = st[j] * nx + st[j + 1] * ny + st[j + 2] * nz
          st[j] -= sn * nx; st[j + 1] -= sn * ny; st[j + 2] -= sn * nz
        } else {
          st[j] = 0; st[j + 1] = 0; st[j + 2] = 0
        }
        this.stuckAt[idx] = step
        ux += st[j] / CONTACT.stick; uy += st[j + 1] / CONTACT.stick; uz += st[j + 2] / CONTACT.stick
      }
      const ul = Math.sqrt(ux * ux + uy * uy + uz * uz)
      if (fn > 0 && ul > 1e-9) {
        const sat = ul > 1 ? 1 / ul : 1
        if (ul > 1 && idx >= 0) { st[j] *= sat; st[j + 1] *= sat; st[j + 2] *= sat }
        const f = this.cMu[c] * fn * sat
        this.cF[3 * c] = -f * ux; this.cF[3 * c + 1] = -f * uy; this.cF[3 * c + 2] = -f * uz
        this.cFt[c] = f * ul
        sumT += (f / CONTACT.slide) * this.contactInvMass(c, ux / ul, uy / ul, uz / ul)
      } else this.cFt[c] = 0
    }
    const scaleT = h * sumT > CONTACT.friction ? CONTACT.friction / (h * sumT) : 1
    this.bodyForce.fill(0)
    for (let c = 0; c < n; c++) {
      const nx = cN[3 * c], ny = cN[3 * c + 1], nz = cN[3 * c + 2]
      const fn = this.cDepth[c]
      let gx = fn * nx, gy = fn * ny, gz = fn * nz
      if (this.cFt[c] > 0) {
        gx += scaleT * this.cF[3 * c]; gy += scaleT * this.cF[3 * c + 1]; gz += scaleT * this.cF[3 * c + 2]
      }
      const body = this.cBody[c]
      this.onBody(body, this.cX[c], this.cT[c], gx, gy, gz, cR[3 * c], cR[3 * c + 1], cR[3 * c + 2])
      const idx = this.cIndex[c]
      const k = idx >= 0 ? idx : -1 - idx
      this.pointLoad[k] += fn
      if (idx < 0) this.solidForce += fn
      this.bodyForce[onFrameBody(body) ? 0 : body === Body.BeamL || body === Body.BeamR ? 2 : 1] += fn
    }
  }

  /**
   * The safety net (task 10's): contact c was deeper than CONTACT.net. The truck is moved out along its normal at once, its
   * motion into it and its turning taken away, and it is counted, so the tests can show it is never needed.
   */
  private rescue(c: number) {
    const nx = this.cN[3 * c], ny = this.cN[3 * c + 1], nz = this.cN[3 * c + 2]
    const d = this.cDepth[c] + 0.02
    this.pos[0] += nx * d
    this.pos[1] += ny * d
    this.pos[2] += nz * d
    const vn = this.vel[0] * nx + this.vel[1] * ny + this.vel[2] * nz
    if (vn < 0) {
      this.vel[0] -= vn * nx
      this.vel[1] -= vn * ny
      this.vel[2] -= vn * nz
    }
    this.omega.fill(0)
    this.heaveRate.fill(0)
    this.rollRate.fill(0)
    this.scalars[3]++
    this.events.push({ kind: 'rescue', index: this.cIndex[c] })
    this.nextLook.fill(0)
    this.stuckAt.fill(-2)
    this.solidsFresh = false
  }
}

/** The first `n` points in bundles (chassis `bundleOf`): those of one body in one cube of `BUNDLE` m; then a bundle a wheel for the
 *  tyres' rings, their middles the wheels' centres. */
function bundled(body: Uint8Array, at: Float64Array, n: number) {
  const cells = new Map<string, number[]>()
  for (let k = 0; k < n; k++) {
    const cell = `${body[k]} ${Math.floor(at[3 * k] / BUNDLE)} ${Math.floor(at[3 * k + 1] / BUNDLE)} ${Math.floor(at[3 * k + 2] / BUNDLE)}`
    const points = cells.get(cell)
    if (points) points.push(k)
    else cells.set(cell, [k])
  }
  const all = cells.size + WHEELS
  const out = { of: new Uint16Array(body.length), body: new Uint8Array(all).fill(Body.Ring), at: new Float64Array(3 * all), size: new Float64Array(all) }
  let b = 0
  for (const points of cells.values()) {
    out.body[b] = body[points[0]]
    for (let i = 0; i < 3; i++) {
      let lo = Infinity, hi = -Infinity
      for (const k of points) { lo = Math.min(lo, at[3 * k + i]); hi = Math.max(hi, at[3 * k + i]) }
      out.at[3 * b + i] = (lo + hi) / 2
    }
    for (const k of points) {
      out.of[k] = b
      out.size[b] = Math.max(out.size[b], length3(at[3 * k] - out.at[3 * b], at[3 * k + 1] - out.at[3 * b + 1], at[3 * k + 2] - out.at[3 * b + 2]))
    }
    b++
  }
  for (let r = 0; r < RING_N; r++) out.of[n + r] = b + (r >> 4)
  for (let i = 0; i < WHEELS; i++) out.size[b + i] = length2(TYRE.radius, TYRE.width / 2)
  return out
}

/** The top of a solid at (x, y), or −∞ off it: a cylinder's and a box's flat tops, a boulder's dome. */
function stepTop(s: Solid, x: number, y: number): number {
  if (s.shape === 'cylinder') return (x - s.x) * (x - s.x) + (y - s.y) * (y - s.y) <= s.radius * s.radius ? s.z1 : -Infinity
  if (s.shape === 'wall') return -Infinity
  if (s.shape === 'hull') {
    const pl = s.planes
    for (let i = 0; i < pl.length; i += 3) if (pl[i] * x + pl[i + 1] * y >= pl[i + 2]) return -Infinity
    return s.z1
  }
  const dx = x - s.centre[0], dy = y - s.centre[1]
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw)
  const u = c * dx + sn * dy, v = -sn * dx + c * dy
  if (s.shape === 'box') return Math.abs(u) <= s.size[0] / 2 && Math.abs(v) <= s.size[1] / 2 ? s.centre[2] + s.size[2] / 2 : -Infinity
  const q = 1 - (u / s.radii[0]) ** 2 - (v / s.radii[1]) ** 2
  return q > 0 ? s.centre[2] + s.radii[2] * Math.sqrt(q) : -Infinity
}
