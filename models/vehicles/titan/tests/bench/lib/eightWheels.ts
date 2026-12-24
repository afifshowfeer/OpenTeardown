/**
 * Phase 3's bench ground: the truck's eight wheels on the road, standing in for the chassis until phase 6 and the whole
 * truck until phase 7. Two kinds:
 *
 * - **truck**: the truck as a point mass on a straight road or round a circle, on a grade, with air drag and rolling
 *   resistance. Round a circle each wheel's contact moves at its own path's speed: the steered axles 1 and 2 roll along
 *   their arcs about a turning centre level with the bogie's middle, axles 3 and 4 roll at their distance from it (their
 *   sideways scrub is left out). The truck moves by Σ kᵢ·Fᵢ (kᵢ each wheel's path speed over the bogie middle's), its
 *   speed measured at the bogie's middle.
 * - **rollers**: each wheel on its own roller (a mass and a viscous load), the truck held.
 *
 * Each wheel has its own grip and load (0: lifted). Loads stay static (times the slope's cosine): no weight transfer.
 * The tyre: Fx = μ·Fz·sin(1.65·atan(12·κ')), where κ' follows the slip over the relaxation length,
 *   σ·dκ'/dt = (ω·r − v) − |v|·κ'
 * so at speed κ' is the slip ratio and at a standstill it is the patch's stretch over σ: a stopped tyre holds what it was
 * twisted to (wind-up stays wound), and lets go when the wheel turns back. κ' is held within ±1.5 (sliding). Its stiffness
 * for the implicit step is r·dFx/dκ'·dκ'/dω, never below zero. The carcass is damped as the car's contact patch is
 * (5,000 N·s/m on 120,000 N/m: 0.04 s times its stiffness), Fd = 0.04·Fz·μ·C·B·dκ'/dt, so that at a standstill, where the
 * relaxation term no longer damps anything, the truck does not rock on its tyres for seconds. Past the force's peak
 * (κ' above 0.117) the patch is sliding, and κ' is slide, not stretch: when the slide stops (the patch's speed over the
 * road below 0.05 m/s, as a locked wheel coming to rest) the patch sticks with the stretch that gives the same force, on
 * the rising side of the curve, so the force does not jump and a stopped truck rocks back a few centimetres instead of
 * being pushed backwards by a slide that has ended. Only with `stickAfterSlide` (phase 4's air rig turns it on): it
 * also fires in phase 3's runs wherever a wheel comes to rest after slipping, and those stay as committed. Phase 6's
 * tyres should do this always. State lives in the rig's buffer; nothing allocated per step.
 */

import { AERO, AXLE_Z, G, GEOMETRY, MASS, TYRE } from '../../../src/spec.ts'
import { WHEELS, type StateLayout, type StateSlice, type WheelLoads } from '../../../src/sim/contracts.ts'

const B = 12
const C = 1.65
const KAPPA_MAX = 1.5
/** Carcass damping over stiffness, s (the car's patch: 5,000 / 120,000). */
const CARCASS_TAU = 0.04
/** κ' at the force's peak: C·atan(B·κ) = π/2. */
const KAPPA_PEAK = Math.tan(Math.PI / (2 * C)) / B
/** Below this speed of the patch over the road, m/s, a sliding patch sticks. */
const STICK_SPEED = 0.05

/** The stretch on the rising side of the curve that gives the same force as κ' (past the peak). */
function stuck(kap: number) {
  const f = Math.sin(C * Math.atan(B * Math.abs(kap)))
  return (Math.sign(kap) * Math.tan(Math.asin(f) / C)) / B
}

export interface GroundSetup {
  kind: 'truck' | 'rollers'
  /** Truck's mass, kg (MASS.total). */
  mass?: number
  /** Rise over run, positive uphill (truck only). */
  grade?: number
  /** The surface's peak grip under each wheel (asphalt 1, ice 0.1): one figure or eight. The tyre takes TYRE.gripShare. */
  grip?: number | readonly number[]
  /** Load on each wheel, N (from MASS.axleLoad), and wheels lifted off the ground. */
  load?: readonly number[]
  lifted?: readonly number[]
  /** Truck: radius of the circle at the bogie's middle, m, positive turning left; 0 for straight. */
  radius?: number
  /** Rollers: each roller's mass, kg, and its load, N per m/s. */
  rollerMass?: number
  rollerLoad?: number
  /** Rolling resistance coefficient (asphalt: TYRE.rollingShare × 0.012). */
  rolling?: number
}

/** Static wheel loads, empty, N: half of each axle's. */
export function staticLoads(axleKg: readonly number[] = MASS.axleLoad) {
  const out: number[] = []
  for (let a = 0; a < 4; a++) out.push((axleKg[a] * G) / 2, (axleKg[a] * G) / 2)
  return out
}

/** Each wheel's path speed over the bogie middle's, on a circle of radius `radius` (positive left) at the bogie's middle. */
export function pathFactors(radius: number) {
  const k = new Float64Array(WHEELS).fill(1)
  if (!radius) return k
  for (let i = 0; i < WHEELS; i++) {
    const a = i >> 1
    const x = (i & 1 ? -1 : 1) * (GEOMETRY.track / 2) // left is +X
    const z = AXLE_Z[a] - GEOMETRY.bogieZ
    const d = radius - x // across to the turning centre
    k[i] = (a < 2 ? Math.sign(d) * Math.hypot(d, z) : d) / radius
  }
  return k
}

// State slots: speed and distance (truck), each wheel's κ', each roller's speed.
const V = 0
const X = 1
const KAP = 2
const ROL = 2 + WHEELS
const SIZE = 2 + 2 * WHEELS

export class EightWheelGround {
  readonly setup: Required<Omit<GroundSetup, 'lifted' | 'load' | 'grip'>>
  readonly slice: StateSlice
  /** Each tyre's force this step, N (forwards on the ground), and its grip × load. */
  readonly force = new Float64Array(WHEELS)
  readonly peak = new Float64Array(WHEELS)
  readonly k: Float64Array
  /** Rollers: each roller's own load, N per m/s, in place of the setup's one figure (a dyno per wheel). */
  rollerLoads: readonly number[] | null = null
  /** Truck: an outside force along its path, N (a shove, a tow, a trailer's pull). */
  push = 0
  private s: Float64Array = new Float64Array(SIZE)
  private readonly theta: number
  /** A slide that has stopped sticks (see above). Off: phase 3's tyre. */
  stickAfterSlide = false
  private readonly sigma = TYRE.relaxation.road.along
  private readonly r = TYRE.rollingRadius

  constructor(layout: StateLayout, setup: GroundSetup) {
    this.setup = {
      kind: setup.kind, mass: setup.mass ?? MASS.total, grade: setup.grade ?? 0, radius: setup.radius ?? 0,
      rollerMass: setup.rollerMass ?? MASS.total / 8, rollerLoad: setup.rollerLoad ?? 0,
      rolling: setup.rolling ?? TYRE.rollingShare * 0.012,
    }
    this.slice = layout.reserve('ground', SIZE)
    this.theta = setup.kind === 'truck' ? Math.atan(this.setup.grade) : 0
    const loads = setup.load ?? staticLoads()
    for (let i = 0; i < WHEELS; i++) {
      const g = setup.grip === undefined ? 1 : typeof setup.grip === 'number' ? setup.grip : setup.grip[i]
      const fz = setup.lifted?.includes(i) ? 0 : loads[i] * Math.cos(this.theta)
      this.peak[i] = g * TYRE.gripShare * fz
    }
    this.k = setup.kind === 'truck' ? pathFactors(this.setup.radius) : new Float64Array(WHEELS).fill(1)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  /** Truck speed at the bogie's middle, m/s (rollers: their mean), and distance, m. */
  get speed() {
    if (this.setup.kind === 'truck') return this.s[V]
    let sum = 0
    for (let i = 0; i < WHEELS; i++) sum += this.s[ROL + i]
    return sum / WHEELS
  }
  set speed(v: number) {
    this.s[V] = v
    for (let i = 0; i < WHEELS; i++) this.s[ROL + i] = v * this.k[i]
  }
  get distance() { return this.s[X] }
  kappa(i: number) { return this.s[KAP + i] }
  /** The ground's speed under wheel i, m/s. */
  contactSpeed(i: number) {
    return this.setup.kind === 'truck' ? this.k[i] * this.s[V] : this.s[ROL + i]
  }
  rollerSpeed(i: number) { return this.s[ROL + i] }
  /** Change the grip under a wheel mid-run (a patch of ice). */
  setGrip(i: number, grip: number, load: number) {
    this.peak[i] = grip * TYRE.gripShare * load * Math.cos(this.theta)
  }

  /** Tyre i's torque on its wheel turning at omega, and its stiffness, for a step of h, into `loads` (overwriting i). */
  tyre(i: number, omega: number, h: number, loads: WheelLoads) {
    const r = this.r, sig = this.sigma
    const v = this.contactSpeed(i)
    // A slide that has stopped sticks (see above).
    const k0 = this.s[KAP + i]
    if (this.stickAfterSlide && Math.abs(k0) > KAPPA_PEAK && Math.abs(omega * r - v) < STICK_SPEED) this.s[KAP + i] = stuck(k0)
    const relax = 1 + (h * Math.abs(v)) / sig
    let kap = (this.s[KAP + i] + (h * (omega * r - v)) / sig) / relax
    let clamped = false
    if (kap > KAPPA_MAX) { kap = KAPPA_MAX; clamped = true }
    if (kap < -KAPPA_MAX) { kap = -KAPPA_MAX; clamped = true }
    const a = Math.atan(B * kap)
    const peak = this.peak[i]
    const dfdk = (peak * Math.cos(C * a) * C * B) / (1 + B * B * kap * kap)
    // The carcass's damping on the rate its stretch changes (none while it slides).
    const damp = clamped ? 0 : CARCASS_TAU * peak * C * B
    let fx = peak * Math.sin(C * a) + (damp * (kap - this.s[KAP + i])) / h
    if (fx > peak) fx = peak
    if (fx < -peak) fx = -peak
    this.force[i] = fx
    loads.torque[i] = -r * fx
    loads.stiff[i] = clamped ? 0 : Math.max(0, (r * (dfdk * h + damp) * r) / sig / relax)
  }

  /** After the driveline's step: each tyre's κ' from the wheel's new speed. */
  settle(i: number, omega: number, h: number) {
    const v = this.contactSpeed(i)
    const relax = 1 + (h * Math.abs(v)) / this.sigma
    const kap = (this.s[KAP + i] + (h * (omega * this.r - v)) / this.sigma) / relax
    this.s[KAP + i] = Math.max(-KAPPA_MAX, Math.min(KAPPA_MAX, kap))
  }

  /** Moves the truck (or the rollers) by h with the tyres' forces. */
  advance(h: number) {
    const s = this.s, st = this.setup
    if (st.kind === 'rollers') {
      for (let i = 0; i < WHEELS; i++) {
        const load = this.rollerLoads ? this.rollerLoads[i] : st.rollerLoad
        // Implicit in the roller's own load, so a stiff dyno cannot ring.
        s[ROL + i] = (s[ROL + i] * st.rollerMass + h * this.force[i]) / (st.rollerMass + h * load)
      }
      return
    }
    let push = 0
    for (let i = 0; i < WHEELS; i++) push += this.k[i] * this.force[i]
    const v = s[V]
    const W = st.mass * G
    const grade = W * Math.sin(this.theta)
    const air = 0.5 * AERO.density * AERO.cda * v * Math.abs(v)
    // Rolling resistance holds at rest like friction: it cannot push the truck backwards.
    const rollCap = st.rolling * W * Math.cos(this.theta)
    const net = push + this.push - grade - air
    let a: number
    if (Math.abs(v) < 1e-3 && Math.abs(net) <= rollCap) a = -v / h
    else a = (net - rollCap * Math.sign(v || net)) / st.mass
    s[V] = v + a * h
    s[X] += s[V] * h
  }
}
