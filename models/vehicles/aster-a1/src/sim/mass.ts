/**
 * The car's mass, centre of mass and moments of inertia from its parts (task 10 phase 4; PERF_PHYSICS_REVAMP decision 10).
 * No 3D code: it runs under node.
 *
 * data.json's components carry no masses, so each big part has a figure here by its kind (illustrative, for this
 * fictional car), placed at the middle of its meshes' bounds in model.glb (car frame: X to the car's left, Y up, Z
 * forward, metres from the model's origin on the ground between the axles) and taken as a solid box of its size. The
 * body shell is what is left: its mass, centre and own moments are solved so that the car as it starts (fuel at the
 * cluster's 74 %, a 75 kg driver in the right-hand seat, no load) weighs 1150 kg with 62 % on the front axle, its
 * centre 0.55 m up, and turns as it always has (380, 1500, 1650 kg·m²). So every number the car was tuned to stays;
 * what is new is that fuel burnt, a passenger and luggage move them, by the parts' own sums.
 *
 * The corners (wheel, tyre, hub, brake, knuckle, part of the arm) stay `VEHICLE.unsprung`: they are not body.
 * Products of inertia (a passenger off to one side tilts the axes a little) are left out: the body turns about its
 * own axes, as before.
 */

import { VEHICLE } from './vehicle.ts'

export type Vec3 = readonly [number, number, number]

export interface Part {
  name: string
  /** kg */
  mass: number
  /** Middle of the part, car frame, m. */
  at: Vec3
  /** Size of the box it is taken as, across (x), up (y) and along (z), m. */
  size: Vec3
}

/** The big parts of the body, each a box (masses illustrative; places and sizes from model.glb's mesh bounds). */
export const PARTS: readonly Part[] = [
  { name: 'engine', mass: 105, at: [-0.01, 0.54, 1.35], size: [0.6, 0.56, 0.55] },
  { name: 'gearbox', mass: 42, at: [0.3, 0.41, 1.27], size: [0.35, 0.3, 0.45] },
  { name: 'radiator', mass: 12, at: [0, 0.52, 1.74], size: [0.86, 0.39, 0.1] },
  { name: 'battery', mass: 14, at: [0.42, 0.61, 1.05], size: [0.16, 0.27, 0.21] },
  { name: 'front subframe', mass: 30, at: [0, 0.33, 1.15], size: [1.0, 0.15, 0.6] },
  { name: 'heating and air', mass: 18, at: [0.03, 0.57, 1.0], size: [0.9, 0.4, 0.6] },
  { name: 'exhaust', mass: 16, at: [-0.07, 0.28, -0.41], size: [0.3, 0.2, 2.9] },
  { name: 'fuel tank', mass: 8, at: [0, 0.21, -0.84], size: [1.07, 0.18, 0.28] },
  { name: 'rear beam', mass: 14, at: [0, 0.3, -1.1], size: [1.3, 0.15, 0.3] },
  { name: 'front seats', mass: 32, at: [0, 0.62, -0.21], size: [1.19, 0.6, 0.6] },
  { name: 'rear seat', mass: 22, at: [0, 0.6, -1.0], size: [1.36, 0.6, 0.6] },
  { name: 'dashboard', mass: 32, at: [0, 0.68, 0.73], size: [1.47, 0.5, 0.35] },
  { name: 'trim', mass: 30, at: [0, 0.85, -0.5], size: [1.6, 1.0, 2.6] },
  { name: 'front doors', mass: 48, at: [0, 0.85, 0.21], size: [1.52, 1.0, 1.2] },
  { name: 'rear doors', mass: 38, at: [0, 0.85, -0.71], size: [1.52, 1.0, 0.64] },
  { name: 'bonnet', mass: 13, at: [0, 0.91, 1.5], size: [1.21, 0.18, 1.0] },
  { name: 'tailgate', mass: 16, at: [0, 1.06, -1.78], size: [1.47, 0.87, 0.46] },
  { name: 'front bumper', mass: 10, at: [0, 0.55, 1.88], size: [1.75, 0.62, 0.34] },
  { name: 'rear bumper', mass: 7, at: [0, 0.5, -1.9], size: [1.75, 0.39, 0.25] },
  { name: 'windscreen', mass: 14, at: [0, 1.19, 0.56], size: [1.45, 0.42, 0.67] },
  { name: 'wiring', mass: 18, at: [0, 0.6, 0.3], size: [1.4, 0.6, 3.0] },
  { name: 'driveshafts', mass: 8, at: [0, 0.35, 1.21], size: [1.3, 0.14, 0.19] },
]

/** The tank: 42 litres (infoFace's range), petrol 0.745 kg/l, its middle low in the tank shell. */
export const FUEL = { litres: 42, density: 0.745, at: [0, 0.2, -0.84] as Vec3, size: [1.0, 0.14, 0.26] as Vec3, start: 0.74 }

/** People: 75 kg each, taken as a box of a seated person, the middle at the hips and chest. The car is right-hand drive. */
const PERSON = 75
const SEATED: Vec3 = [0.45, 0.8, 0.45]
const DRIVER: Vec3 = [-0.37, 0.7, -0.25]
const PASSENGER: Vec3 = [0.37, 0.7, -0.25]
const REAR: readonly Vec3[] = [[0.42, 0.68, -1.02], [0, 0.7, -1.02], [-0.42, 0.68, -1.02]]
/** Luggage behind the rear seat. */
const LUGGAGE = { mass: 40, at: [0, 0.55, -1.55] as Vec3, size: [1.1, 0.4, 0.45] as Vec3 }

/** Who and what rides along: the driver alone, a passenger beside them, or five people and 40 kg of luggage. */
export type Load = 'driver' | 'passenger' | 'full'
export const LOADS: readonly Load[] = ['driver', 'passenger', 'full']

export interface MassState {
  /** Fuel left, 0 to 1 of the tank. */
  fuel: number
  load: Load
}

export const START: Readonly<MassState> = Object.freeze({ fuel: FUEL.start, load: 'driver' as Load })

/** What rides along in a state: fuel and people (the driver always), as parts. */
export function riders(s: MassState): Part[] {
  const out: Part[] = [
    { name: 'fuel', mass: Math.max(0, Math.min(1, s.fuel)) * FUEL.litres * FUEL.density, at: FUEL.at, size: FUEL.size },
    { name: 'driver', mass: PERSON, at: DRIVER, size: SEATED },
  ]
  if (s.load !== 'driver') out.push({ name: 'passenger', mass: PERSON, at: PASSENGER, size: SEATED })
  if (s.load === 'full') {
    REAR.forEach((at, i) => out.push({ name: `rear ${i + 1}`, mass: PERSON, at, size: SEATED }))
    out.push({ name: 'luggage', ...LUGGAGE })
  }
  return out
}

export interface CarMass {
  /** The whole car, kg, corners included. */
  mass: number
  /** The body without its corners, kg, and its centre, car frame. */
  sprung: number
  cg: [number, number, number]
  /** The body's moments about its own centre, kg·m²: roll (about the car's Z), pitch (X), yaw (Y). */
  inertia: { roll: number; pitch: number; yaw: number }
}

/** Sums of mass, first moments and second moments (about the car frame's origin) of a list of parts. */
class Sums {
  m = 0
  mx = 0; my = 0; mz = 0
  /** Σ m·x², Σ m·y², Σ m·z² of the points, plus the boxes' own (m/12 × size²). */
  xx = 0; yy = 0; zz = 0
  add(p: Part, sign = 1) {
    const m = p.mass * sign
    const [x, y, z] = p.at
    const [w, h, l] = p.size
    this.m += m
    this.mx += m * x; this.my += m * y; this.mz += m * z
    this.xx += m * (x * x + (w * w) / 12)
    this.yy += m * (y * y + (h * h) / 12)
    this.zz += m * (z * z + (l * l) / 12)
  }
  /** Moments about the axes through c (no products). */
  about(c: readonly number[]) {
    const xx = this.xx - 2 * c[0] * this.mx + this.m * c[0] * c[0]
    const yy = this.yy - 2 * c[1] * this.my + this.m * c[1] * c[1]
    const zz = this.zz - 2 * c[2] * this.mz + this.m * c[2] * c[2]
    return { roll: xx + yy, pitch: yy + zz, yaw: xx + zz }
  }
}

/** Wheel centres the shell is solved against: the corners' y and z (the car is the same either side). */
export interface Axles {
  /** Front and rear wheel centres along the car, and their height, m. */
  front: number
  rear: number
  height: number
}

/**
 * The body shell (the remainder) for a wheel layout: solved once so `START` reproduces `VEHICLE`'s mass, front share,
 * centre height and moments. Its own spread is a box's second moments, so it must be one a real shell could have:
 * tests/mass.test.ts checks each is positive.
 */
export function shellFor(ax: Axles) {
  const M = VEHICLE.mass
  const mf = VEHICLE.unsprung.front, mr = VEHICLE.unsprung.rear
  const sprung = M - 2 * (mf + mr)
  const zCar = ax.rear + VEHICLE.frontShare * (ax.front - ax.rear)
  const cg = [0, (M * VEHICLE.cgHeight - 2 * (mf + mr) * ax.height) / sprung, (M * zCar - 2 * mf * ax.front - 2 * mr * ax.rear) / sprung]
  const s = new Sums()
  for (const p of PARTS) s.add(p)
  for (const p of riders(START)) s.add(p)
  const mass = sprung - s.m
  const at: Vec3 = [(sprung * cg[0] - s.mx) / mass, (sprung * cg[1] - s.my) / mass, (sprung * cg[2] - s.mz) / mass]
  // The shell's own second moments (Σ m·x² about its middle, and so on) that make the whole body's moments the design's.
  const known = s.about(cg)
  const d = [at[0] - cg[0], at[1] - cg[1], at[2] - cg[2]]
  const want = VEHICLE.inertia
  const roll = want.roll - known.roll - mass * (d[0] * d[0] + d[1] * d[1])
  const pitch = want.pitch - known.pitch - mass * (d[1] * d[1] + d[2] * d[2])
  const yaw = want.yaw - known.yaw - mass * (d[0] * d[0] + d[2] * d[2])
  // roll = Sxx + Syy, pitch = Syy + Szz, yaw = Sxx + Szz
  const spread: Vec3 = [(roll + yaw - pitch) / 2, (roll + pitch - yaw) / 2, (pitch + yaw - roll) / 2]
  return { mass, at, spread }
}

/** The car's mass, centre and moments for a state and wheel layout. */
export function carMass(s: MassState, ax: Axles, shell = shellFor(ax)): CarMass {
  const sums = new Sums()
  for (const p of PARTS) sums.add(p)
  for (const p of riders(s)) sums.add(p)
  const sh = shell
  sums.m += sh.mass
  sums.mx += sh.mass * sh.at[0]; sums.my += sh.mass * sh.at[1]; sums.mz += sh.mass * sh.at[2]
  sums.xx += sh.mass * sh.at[0] * sh.at[0] + sh.spread[0]
  sums.yy += sh.mass * sh.at[1] * sh.at[1] + sh.spread[1]
  sums.zz += sh.mass * sh.at[2] * sh.at[2] + sh.spread[2]
  const sprung = sums.m
  const cg: [number, number, number] = [sums.mx / sprung, sums.my / sprung, sums.mz / sprung]
  const mass = sprung + 2 * (VEHICLE.unsprung.front + VEHICLE.unsprung.rear)
  return { mass, sprung, cg, inertia: sums.about(cg) }
}

/** The weight on each axle and the centre's height of the whole car standing, for Readouts and the tests. */
export function standing(c: CarMass, ax: Axles) {
  const mf = VEHICLE.unsprung.front, mr = VEHICLE.unsprung.rear
  const z = (c.sprung * c.cg[2] + 2 * mf * ax.front + 2 * mr * ax.rear) / c.mass
  const y = (c.sprung * c.cg[1] + 2 * (mf + mr) * ax.height) / c.mass
  const x = (c.sprung * c.cg[0]) / c.mass
  return { frontShare: (z - ax.rear) / (ax.front - ax.rear), height: y, across: x }
}
