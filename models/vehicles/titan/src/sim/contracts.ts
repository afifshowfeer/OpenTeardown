/**
 * The contracts between the truck's two lanes of work (TRUCK.md 3.11): how the driveline (lane A: engine, clutch, gearbox,
 * differentials, brakes, air) meets the chassis (lane B: frame, axles, springs, bogie, steering, tyres, contacts), how the
 * driver's controls reach both, and how the whole truck's state is held so a replay or a worker can copy it exactly.
 * Both lanes code to this file; a change here is the smallest possible and noted in TRUCK.md section 8.
 *
 * It generalises the car's join (aster-a1 src/sim/testDrive.ts and drivetrain.ts):
 * - The car's `WheelLoad` (torqueL, torqueR, stiffL, stiffR for two front wheels) becomes `WheelLoads` for eight wheels,
 *   same meaning and signs: the outside torque on a wheel, positive turning it forwards, and its stiffness (how fast that
 *   torque falls as the wheel speeds up, ≥ 0), so the driveline can treat tyre and brake implicitly.
 * - Brakes and rolling resistance are friction: the car's `wheelTorque` turns a friction capacity into a damper whose rate
 *   is capacity / max(|ω|, HOLD), so it brings a wheel to rest and holds it without reversing it. `addFriction` is that rule.
 * - The car's `Vehicle` owns the wheel speeds of its undriven wheels and takes tyre forces `fx`, `fy` per corner from the
 *   caller. The truck's chassis instead gives the driveline its tyres' torque on each wheel and takes back every wheel's
 *   speed and each axle housing's torque reaction: all eight wheels are driven (or rolling free when the front drive is out).
 *
 * No 3D code, no allocation in anything a step calls. Wheel order everywhere: axle-major, left then right (0 = 1L,
 * 1 = 1R, 2 = 2L, … 7 = 4R). Axles 0 to 3 front to back. Left is the truck's +X (spec.ts).
 */

import type { Ground } from '@openteardown/drive/world/ground.ts'

// ---------------------------------------------------------------------------------------------------------------------
// Counts, indices and time steps
// ---------------------------------------------------------------------------------------------------------------------

export const AXLES = 4
export const WHEELS = 8

/** Wheel index from axle (0 to 3) and side (0 left, 1 right). */
export function wheelIndex(axle: number, side: number) {
  return 2 * axle + side
}

/** Body, axles, contacts and air: 1 kHz (task 10's BODY_STEP, the car's testDrive.ts). */
export const BODY_STEP = 1 / 1000
/** Driveline, clutch, gearbox, wheels' spin, tyre slip and brakes: 4 kHz inside each body step (the car's DRIVELINE_STEP). */
export const DRIVELINE_STEP = 1 / 4000
export const SUBSTEPS = 4
/** Air system: once per body step. Assists (the Helped and Automatic driver): 100 Hz. */
export const AIR_STEP = BODY_STEP
export const ASSIST_STEP = 1 / 100

/** Below this wheel speed, rad/s, friction counts as holding (the car's HOLD in testDrive.ts). */
export const HOLD = 1e-4

// ---------------------------------------------------------------------------------------------------------------------
// Chassis → driveline, each driveline sub-step
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Outside torques on the eight wheels (the car's `WheelLoad`, widened). Filled afresh before each driveline sub-step:
 * the chassis writes its tyres' share (`tyreTorque` from `ChassisModule`), the brakes add theirs with `addFriction`.
 */
export interface WheelLoads {
  /** N·m about each wheel's axis, positive turning it forwards. */
  torque: Float64Array
  /** d(−torque)/dω, N·m per rad/s, ≥ 0. */
  stiff: Float64Array
}

export function newWheelLoads(): WheelLoads {
  return { torque: new Float64Array(WHEELS), stiff: new Float64Array(WHEELS) }
}

/**
 * Adds friction (a brake, rolling resistance, a spring brake), N·m of capacity ≥ 0, to wheel i turning at omega: as the
 * car does it, a damper of rate capacity / max(|ω|, HOLD), so treated implicitly it stops a wheel and holds it.
 */
export function addFriction(loads: WheelLoads, i: number, capacity: number, omega: number) {
  const rate = capacity / Math.max(Math.abs(omega), HOLD)
  loads.torque[i] -= rate * omega
  loads.stiff[i] += rate
}

// ---------------------------------------------------------------------------------------------------------------------
// Driveline → chassis
// ---------------------------------------------------------------------------------------------------------------------

/** What the driveline gives back after each sub-step. */
export interface DrivelineOutput {
  /** Each wheel's spin, rad/s, positive rolling forwards. */
  wheelSpeed: Float64Array
  /**
   * Torque reaction on each axle housing about the axle's own axis, N·m, as a component about the truck's +X: the torque
   * its crown wheel and hub reductions take, pushing the housing round opposite to the wheels (axle wrap, the bogie's load
   * shift on a climb). +X is the way the wheels roll forwards, and pitches the nose down; so under drive this is negative
   * (the housing's nose rises), under braking through the driveline positive. (Phase 3 corrected this comment: it said
   * "positive is nose up (about +X)", which cannot both hold.) Averaged over the body step by the caller.
   */
  housingTorque: Float64Array
  /**
   * Reaction on each axle housing about the truck's +Z (its long axis), N·m: the propshafts' torque taken by its pinion
   * (and, in axles 2 and 3, its inter-axle differential), which tries to roll the axle against its springs. Shafts turn as
   * the crank does, clockwise seen from the front (about −Z), so under drive this is negative. With `engineReaction` it
   * sums to the driveline's own spin-up: nothing is pushed from nowhere. Added in phase 3.
   */
  housingRoll: Float64Array
  /**
   * Reaction of the frame-mounted driveline (engine, gearbox, transfer case) on the frame about the truck's +Z, N·m: the
   * frame's twist on throttle, positive under drive. Phase 3's driveline gives the gearbox's and transfer case's share
   * (their shafts' spin-up and the front and rear propshafts' torque, less the clutch's); the engine adds its crank's.
   */
  engineReaction: number
}

export function newDrivelineOutput(): DrivelineOutput {
  return { wheelSpeed: new Float64Array(WHEELS), housingTorque: new Float64Array(AXLES), housingRoll: new Float64Array(AXLES), engineReaction: 0 }
}

/** The driveline as lane A builds it (phase 3; joined in phase 7). */
export interface DrivelineModule {
  /** Advances one sub-step of `h` (DRIVELINE_STEP) with the outside loads on the wheels; writes `out`. */
  step(h: number, controls: Controls, loads: WheelLoads, out: DrivelineOutput): void
  /** Sets every shaft and wheel to rest (a reset of the truck). */
  stop(): void
}

// ---------------------------------------------------------------------------------------------------------------------
// The chassis, as lane B builds it (phase 6)
// ---------------------------------------------------------------------------------------------------------------------

/** Each axle's pose against the frame, for the driveline's propshaft angles (drawn) and the views. */
export interface AxlePose {
  /** Heave, m, positive in bump (towards the frame); roll, rad, positive left side up; and the housing's pitch against the
   *  frame, rad, positive nose up (axle wrap). */
  heave: Float64Array
  roll: Float64Array
  pitch: Float64Array
}

/** A force and moment on the frame from outside the truck (a trailer later, 3.12; a test's pull now). Truck frame. */
export interface ExternalLoad {
  /** Where it acts (spec GEOMETRY.coupling for a trailer), m; the force, N; and a moment, N·m. */
  point: Float64Array
  force: Float64Array
  moment: Float64Array
}

export function newExternalLoad(): ExternalLoad {
  return { point: new Float64Array(3), force: new Float64Array(3), moment: new Float64Array(3) }
}

export interface ChassisModule {
  /** Wheel spin, rad/s: the driveline's, read by the tyres each sub-step. The chassis does not integrate it itself. */
  readonly wheelSpeed: Float64Array
  readonly axles: AxlePose
  /** Finds where every tyre, body point, axle housing and beam meets the ground and solids, once per body step. */
  contact(ground: Ground): void
  /**
   * Tyre i's torque on its wheel at spin omega (N·m, positive forwards) and that torque's stiffness, for one sub-step of h:
   * written into `loads` (overwriting wheel i). The tyre's forces are kept and averaged for the body, as the car's are.
   */
  tyreTorque(i: number, omega: number, h: number, loads: WheelLoads): void
  /** Rolling resistance on wheel i, N·m of friction capacity (the surface's coefficient × load × radius). */
  rollingCapacity(i: number): number
  /** Moves frame, axles and bogie by one body step, with the driveline's housing reactions and any outside load. */
  integrate(h: number, ground: Ground, driveline: DrivelineOutput, external: ExternalLoad | null): void
}

// ---------------------------------------------------------------------------------------------------------------------
// Controls: one record per body step, recorded by the replay and the bug recorder
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Everything the driver (or an assist working the controls as a driver would) does. Keys, pad and touch only set these;
 * the physics decides what happens (TRUCK.md 5.2). All numbers, so a record packs into a Float64Array (`packControls`).
 */
export interface Controls {
  /** Pedals, 0 up to 1 floored. The clutch: 1 = pressed (disengaged), the clutch brake in its last 5 %. */
  throttle: number
  brake: number
  clutch: number
  /** Where the steering wheel is wanted, −1 full right to 1 full left. */
  steer: number
  /**
   * The hand on the gear lever: where it pushes the lever in the gate, X across (−1 the R/L plane, 0 the 1/5-2/6 plane,
   * 1 the 3/7-4/8 plane) and Y along (1 forwards: R, 1/5, 3/7; −1 back: L, 2/6, 4/8; 0 neutral). shifter.ts moves the
   * lever towards it as far as the gate, the detents and the collars let it.
   */
  leverX: number
  leverY: number
  /** How hard the hand pushes, 0 (let go: the neutral spring centres it across) to 1. */
  leverForce: number
  /** Range switch: 0 low, 1 high. Splitter button: 0 lo, 1 hi. (Both preselect; the gearbox shifts when it can.) */
  range: number
  split: number
  /** Endurance brake stalk: 0 off, 1 stage 0 (exhaust brake), 2 stage 1, 3 stage 2. */
  engineBrake: number
  /** Spring brake hand valve: 1 applied (parked), 0 released. */
  parkBrake: number
  /** Lock switch 0 to 3 (spec DRIVELINE.lockPositions). Front drive: 0 out (8x4), 1 in (8x8). */
  locks: number
  frontDrive: number
  /** Hand throttle's rpm, 0 when off. */
  handThrottle: number
  /** Key: 0 off, 1 on (running), 2 held at start. */
  key: number
  horn: number
  /** Lamps as bits: 1 dipped, 2 main, 4 indicator left, 8 indicator right, 16 hazards, 32 beacon. Tail, brake and
   *  reversing lamps follow the truck. */
  lamps: number
  /** Assist level (3.10): 0 Realistic, 1 Helped, 2 Automatic, 3 Ultra Realistic. In the record so a replay drives the same. */
  assist: number
  /** Automatic's + / − and hold: −1, 0 or 1 per press; 1 while hold is on. */
  autoShift: number
  autoHold: number
  /** Anti-stall, 0 off (the default) or 1. */
  antiStall: number
}

/** The record's fields in their packed order. Add new fields only at the end, so old recordings still read. */
export const CONTROL_KEYS = [
  'throttle', 'brake', 'clutch', 'steer', 'leverX', 'leverY', 'leverForce', 'range', 'split', 'engineBrake', 'parkBrake',
  'locks', 'frontDrive', 'handThrottle', 'key', 'horn', 'lamps', 'assist', 'autoShift', 'autoHold', 'antiStall',
] as const satisfies readonly (keyof Controls)[]

export function newControls(): Controls {
  return {
    throttle: 0, brake: 0, clutch: 0, steer: 0, leverX: 0, leverY: 0, leverForce: 0, range: 0, split: 0, engineBrake: 0,
    parkBrake: 1, locks: 0, frontDrive: 0, handThrottle: 0, key: 0, horn: 0, lamps: 0, assist: 1, autoShift: 0, autoHold: 0,
    antiStall: 0,
  }
}

export function packControls(c: Controls, out: Float64Array, offset = 0) {
  for (let i = 0; i < CONTROL_KEYS.length; i++) out[offset + i] = c[CONTROL_KEYS[i]]
}

export function unpackControls(src: Float64Array, offset: number, c: Controls) {
  for (let i = 0; i < CONTROL_KEYS.length; i++) c[CONTROL_KEYS[i]] = src[offset + i]
}

// ---------------------------------------------------------------------------------------------------------------------
// The truck's state: one flat buffer
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Every number that changes during a drive lives in one Float64Array, so a replay snapshot, the bug recorder, a test's
 * "same input, same drive" check and task 10's worker each copy one buffer. Each module reserves its slices when the
 * truck is built (before `allocate`) and keeps views into the buffer (`view`); it never holds changing state elsewhere.
 * Whole numbers (gear states, flags) are stored as floats. Typical use:
 *
 *   const layout = new StateLayout()
 *   const s = layout.reserve('engine', 6)
 *   const buffer = layout.allocate()
 *   const engine = layout.view(buffer, s)   // engine[0] = crank speed, …
 */
export interface StateSlice {
  name: string
  offset: number
  length: number
}

export class StateLayout {
  readonly slices: StateSlice[] = []
  size = 0
  private sealed = false

  reserve(name: string, length: number): StateSlice {
    if (this.sealed) throw new Error(`State is already allocated; reserve "${name}" before allocate()`)
    if (this.slices.some((s) => s.name === name)) throw new Error(`State slice "${name}" is reserved twice`)
    const slice = { name, offset: this.size, length }
    this.slices.push(slice)
    this.size += length
    return slice
  }

  allocate(): Float64Array {
    this.sealed = true
    return new Float64Array(this.size)
  }

  view(buffer: Float64Array, slice: StateSlice): Float64Array {
    return buffer.subarray(slice.offset, slice.offset + slice.length)
  }

  /** The slice holding an index of the buffer: for a determinism test that names the first number to differ. */
  find(index: number): StateSlice | undefined {
    return this.slices.find((s) => index >= s.offset && index < s.offset + s.length)
  }
}
